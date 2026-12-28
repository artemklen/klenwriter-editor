# Clipboard pipeline

OSR-47 adds optional KWDJ plain/HTML conversion to the mounted SDK2 editor.
The default generic DOM adapter owns browser events, target freshness and raw
recovery; a profile codec supplies conversion. Rust admits the fragment and
executes one atomic command with isolated history.

```ts
import { kwdjClipboardCodec } from '@klenwriter/editor-kwdj/clipboard';

const mounted = mountEditor({
  element, editor, renderers,
  clipboard: {
    codec: kwdjClipboardCodec({
      allow_origin_relative: true,
      allowed_schemes: ['https'],
    }),
  },
});
```

The codec requires an explicit URL policy. It can narrow the native http(s)
and origin-relative subset. It cannot broaden native admission. The optional
subpath lazy loads the [parse5 adapter](adr/006-clipboard-parser-boundary.md).
Neither source HTML nor parsed nodes enter the editor DOM.

## Formats and structure

The paste event captures exposed `text/plain` and `text/html` strings synchronously.
Complete HTML takes precedence. A causal unsupported/unsafe rich branch may use
independently captured complete plain text, with ordered diagnostics. A missing,
oversize or unread rich representation cannot establish fallback eligibility.
Declared files/media prevent text fallback. The reserved internal MIME
`application/vnd.klenwriter.editor.fragment+json` receives explicit refusal;
it does not change profiles or authorize a structured payload.

### Plain text with empty format lists

Some external X11 clipboard owners expose text to Linux WebKit even though
the paste event lists no formats. A mounted editor with a clipboard codec
can read this text on a trusted browser paste. After successfully reading
all metadata and finding zero types, zero items and zero files, the owner
calls `getData('text/plain')` once during that event. It never requests
HTML in this case. The rule depends on the event data, without browser
detection. It leaves programmatic `mounted.clipboard.paste(source)` and
synthetic events on the declared-format path.

The receipt keeps `availability: 'not_declared'` and the original empty
lists. A nonempty string within the normal capture limits gets
`readAttempted: true` and `status: 'complete_local'`. The codec, native
admission and history checks still apply. Missing or incomplete metadata,
any listed format, an item or a file prevents this extra read. The check
can only describe what the browser exposes.

An empty return gives `no_selected_format` with zero units, a failed read
gives `representation_read_failed`, and an oversized return gives
`representation_limit`. None can replace a selection. Check the
[recovery receipt](#recovering-a-refused-paste-in-a-host) before retrying.
If no original was retained, keep the source open. After resolving the
receipt, the author can copy again from a plain text field they control.
The host should leave clipboard reads to the editor.

The optional Linux control compares a textarea and the mounted editor using
real X11 selections. It covers Chromium and Playwright WebKit on Linux.
Safari requires its own verification. After the workspace build, with
`xvfb-run`, `xauth`, `xclip` and the Playwright browsers installed, run
the test on a disposable display.

```sh
env -u WAYLAND_DISPLAY GDK_BACKEND=x11 xvfb-run -a npx playwright test --config playwright.clipboard-x11.config.js
```

### Bold and italic in external HTML

The KWDJ decoder reads two literal properties from the `style` attribute of
supported inline elements such as `span`, `b`, `strong`, `i` and `em`. Each
element inherits its parent's marks. The tag supplies its mark first, then
the two properties can change the marks for that element and its children.

| Property | Add a mark | Remove a mark |
| --- | --- | --- |
| `font-weight` | `bold`, `700` add `strong` | `normal`, `400` |
| `font-style` | `italic` adds `emphasis` | `normal` |

For example, this fragment preserves bold on the first word, an unmarked
space and italic on the last two words.

```html
<b style="font-weight:normal"><span style="font-weight:700">Клён</span> <span style="font-style:italic">и дуб</span></b>
```

A single neutral outer `b` may also wrap whole `p` elements. ASCII whitespace
and comments can surround the group or separate its paragraphs.
Other block mixtures, including
a separate trailing `br` after this group, remain unsupported. The decoder
does not evaluate CSS, consult stylesheets or use a provider's class or ID
to infer formatting. It drops source attributes and reports
`clipboard.editor_metadata_ignored` on a successful conversion with metadata.
Other styles such as color are discarded.

Repeated weight or style declarations, unsupported values, `font` or
`all` shorthands, CSS escapes, comments and incompatible mark combinations
can prevent rich conversion. Only separately captured complete plain text
can then be used. The host receives `clipboard.rich_branch_rejected`,
`clipboard.plain_fallback_used` and `clipboard.unsupported_semantics`.
Without that text, the owner retains the refused input for recovery.
Media, unsafe links and parser limits keep their own checks and diagnostics.
This subset makes no general promise of Word or Google Docs fidelity.

### Whitespace and block boundaries

An inline selection can consist entirely of Unicode space separators
(`Zs`, including U+0020, U+00A0, U+2009, U+202F and U+3000), tabs (U+0009)
and literal zero-width no-break spaces (U+FEFF). Paste preserves those
characters and their supported marks. Bare horizontal whitespace is valid
as a complete HTML fragment. Indentation between blocks and standalone
whitespace containing a line break still do not create paragraphs.

Browsers can drop spaces and tabs on the way to the system clipboard.
For a whitespace-only inline selection containing U+0020 or TAB, the HTML
writer encloses the escaped fragment and its marks in `<pre><span>…</span></pre>`.
The decoder accepts this form only as an isolated fragment with the same
whitespace restriction. General preformatted blocks remain unsupported.
The writer escapes a leading U+FEFF as `&#65279;` so the browser cannot
consume it as a byte-order mark. If the extra HTML would exceed 524288
UTF-16 units, the codec refuses the write before a cut can delete text.
The whitespace wrapper must also fit the 8192-node limit, counting both
wrapper elements, each text leaf and each mark.

The editor supplies the original characters in `text/plain` and preserves
the plain string it actually receives. A plain-only consumer may lose an
initial U+FEFF in transit. Chromium and WebKit on Linux X11 both dropped it
in plain text during testing. Keep the HTML representation for a lossless
round trip. A successful paste takes one Undo and leaves recovery available.

When copying one prose paragraph, a range can start at the end of the
preceding paragraph or end at the start of the next one. The mounted KWDJ
codec omits those empty, clipped edges from both representations. Six pastes
at the same caret therefore give six consecutive copies. Press Enter between
pastes for separate paragraphs. Hard breaks and formatting inside the copied
paragraph survive rich paste.

Select whole blocks to include intentional empty paragraphs. The HTML writer
uses `<p><span></span></p>` for a whole empty paragraph. This keeps the
paragraph on the WebKit pasteboard. At either edge it tells the decoder to
keep the copied blocks separate from the surrounding text. A single empty
paragraph needs HTML to carry its structure. Empty plain text alone cannot
represent it.

The DOM owner supplies the optional `action` to `ClipboardCodec.encode`.
A codec can return `copyText` alongside `html` for copy, subject to the same
1 MiB UTF-8 limit. Cut keeps the entire range being deleted. Native
`selection_text` and `selection_fragment` reads and plain-only mounts
continue to expose the complete selection.

Plain prose preserves punctuation literally, maps single newlines to hard breaks
and blank runs to paragraph boundaries.

In a `poetry` document the mounted KWDJ codec follows the native selection.

* Inside one ordinary `paragraph`, paste one nonempty `text/plain` line at
  the caret or over selected text. Leading spaces stay literal. The profile
  stays `poetry`. One Undo restores the paragraph and selection. Redo
  reapplies the same edit. No host profile switch is needed.
* The paragraph path refuses line breaks (including leading and trailing
  breaks), HTML even alongside plain text, headings, and ranges that leave
  the paragraph. Selecting from one paragraph across a verse into another
  paragraph cannot silently remove that verse. The mounted owner retains
  refused input within the capture limits for recovery.
* Within a `verse_line`, one plain line preserves the destination indent.
  Leading spaces stay in the text. For multiple lines the codec passes
  plain verse lines and stanza breaks to native admission. Incompatible
  line attributes at a splice still cause a refusal.

The native `poetry` / `prose_block` context offers only `inline` for a
single paragraph. Older builds that offer both fragment kinds cannot
distinguish a range across paragraphs. The codec refuses that ambiguous
target. Standalone `decodeClipboard` lacks a native selection read and
continues to refuse this combination. Custom codecs also see the narrower
offer in `clipboard_context`. Admission for direct fragment commands is
unchanged. Use `query_command` to check a specific command.

These paste paths do not add rich HTML serialization of poetry.
Line ending conversion belongs to this explicit format decoder. Core text is not
implicitly normalized to NFC or passed through typography/Markdown rules.
Raw recovery preserves the exact exposed UTF-16 strings, including unpaired
surrogates which semantic admission refuses. Browser/OS clipboard transformations
must be measured separately from exact code-point equality and NFC equivalence.
Browser writers can also add encoding metadata and resolve relative link URLs.
The decoder ignores only an inert root HTML `meta` with one exact UTF-8 charset
attribute, with an explicit metadata diagnostic. It never reconstructs a relative
URL from an exposed absolute URL. Platform write confirmation acknowledges the
write; lexical format fidelity is a separate observation. A host requiring only
portable absolute links can set `allow_origin_relative: false`.

Native clipboard reads expose a small profile context or an ID-free fragment,
with the original directed selection and stamp. The separate ABI2 formats are
`org.klenwriter.kwdj/clipboard-context/1` and
`org.klenwriter.kwdj/clipboard-fragment/1`. ABI1 remains closed.
Compatible sibling text blocks support partial cross-block replacement with
marks and hard breaks. Open start/end edges retain compatible outside headers;
closed blocks retain their own structure. Partial cross-parent/list/cell shapes
and incompatible open headers refuse. An empty fragment forest refuses without
moving the caret; an explicit empty paragraph remains a real inserted block.

The KWDJ SDK2 clipboard API uses the current text block for inline copy and
paste within a table cell. It exports a rectangular cell selection as a
closed table fragment with its admitted spans and accepts the fragment at
a valid closed-block target.
An insertion target spanning text blocks in different cells or selecting a
cell rectangle returns `clipboard.invalid_context` and preserves the
document and revision.

With the 1.1.0 registry and renderers, selecting a whole captioned table
copies its caption and cells. Rich paste at a closed block boundary
preserves a single leading, text-only HTML `<caption>`, including an empty
string. The plain text representation starts with the caption on its own
line, with tabs between cells and line breaks between rows. One Undo
restores the document and selection. Cell content and spans must be
representable by the existing HTML codec.

Native SDK2 fragments distinguish an absent `attrs` object from an empty
or nonempty `attrs.caption`. The original Rust `Fragment` and
`Node::Table { content }` remain unchanged. SDK2 carries the extra attribute
by table path alongside the decoded command. Profile 1.0.0 retains its
original admission rules.

The mounted clipboard still handles ordinary text within a cell.
Its insertion gate refuses rich tables without captions, cell rectangles
and other unsupported fragments, preserving the raw capture for host recovery.
Safe copy serialization emits escaped allowlisted HTML. Open heading edges
refuse because external HTML cannot preserve partial heading openness; closed
headings remain supported. A complete prose scene break uses a bare `<hr>` and
round-trips as a closed `scene_break` block. Semantics which cannot
roundtrip through that serializer refuse rather than being flattened.

## Copy text from a verse line

The default KWDJ codec refuses to flatten poetry. For Copy within one
`verse_line`, the host can explicitly offer plain text. For example, let
the author enable a labelled setting before selecting text in the editor.

```html
<label>
  <input type="checkbox" id="plain-verse">
  Allow copying one verse line as plain text, dropping line structure,
  indentation and formatting
</label>
```

```ts
import { kwdjClipboardCodec } from '@klenwriter/editor-kwdj/clipboard';

const allow = document.querySelector<HTMLInputElement>('#plain-verse');
const codec = kwdjClipboardCodec(
  { allow_origin_relative: false, allowed_schemes: ['https'] },
  { confirmVerseLineCopy: () => allow?.checked === true },
);
// Pass { codec } as the clipboard option when mounting the editor.
```

The callback receives a frozen description for each eligible Copy.
`format` is `text/plain`, `omits` is `['verse_line', 'indent', 'marks']`
and `hasMarks` describes the selected text. The description contains no
manuscript text or identifiers. Only synchronous `true` permits the write.
Returning a promise, throwing or changing the active selection during
confirmation prevents the write. Keep focus in the editor.

The mounted owner checks both native projections and the native verse
context. Only an inline range of text in one verse line qualifies. For
example, offsets 1 through 5 (exclusive) of `ЛесШумит` yield `есШу`.
Literal spaces survive. The line's indent attribute adds no characters.
Simple marks (strong, emphasis, strike, code, subscript and superscript)
are discarded after confirmation. Links, references, atoms, hard breaks,
multiple lines, whole blocks and stanza boundaries remain unsupported.
An initial U+FEFF is refused because a plain clipboard may strip it.
Ordinary paragraphs in a poetry document do not qualify.

Rich `encode` still refuses this selection. The optional codec hook
`confirmPlainCopy` can authorize only the original native text after a
rich refusal. The owner calls `write({text})` if supplied, otherwise
`writeText(text)` or the platform default. A host writer must support this
plain-only payload and resolve only after the actual write. No HTML, private
IDs or editor MIME type are supplied. Use `onResult` for the final receipt
and report refusals or writer failures to the author. This setting never
authorizes Cut. Copy and refused Cut leave the document and history intact.

## Ownership and platform completion

Before insertion, the owner rechecks full native stamp, session context, private
selection intent, actual live directed range, focus, access, mode and composition.
A final validation also runs after the host command gate. Changes do not cause
recapture, rebasing or retry. The original completed/queued native ticket remains
the publication receipt.

Copy/cut uses a confirmed platform writer. `writeText(text)` supports plain output;
`write({text,html})` can provide a trusted host rich writer returning a completion
promise. Defaults use this document's `navigator.clipboard` APIs. Event `setData`
is never write confirmation. Rich copy/cut leaves the event payload empty so the
browser's event completion cannot race that writer with a second pasteboard write.
The legacy plain event payload remains available. Cut deletes once, only after
writer confirmation and a new full target check. A late/failed write cannot replay deletion.

A failed paste retains one raw slot. Further paste attempts cannot displace it:

```ts
const recovery = mounted.clipboard.takeRecovery(); // transfers ownership
// Or explicitly release the retained slot:
mounted.clipboard.releaseRecovery();
```

Recovery includes per-format completeness, metadata, original target and causal
reason/diagnostics. A complete local string snapshot is distinct from a durable
host write or storage acknowledgement. It contains no retained ClipboardEvent or
DataTransfer. `destroy().clipboardRecovery` transfers a terminal snapshot, or
returns a completion promise while retired work still actually owns the slot.
Document `RecoveryPacket.originalInput` keeps its original meaning.

Capture reads at most 16 total metadata entries, MIME length128 UTF-16 units,
524288 units per representation and1048576 total retained units. Initial
`getData` materialization is outside these post-read limits. The parser bounds
source, construction, attributes, depth, copies and logical work; see exported
`clipboardParserLimits`. The decoder caps output at8192 nodes. Native profile,
work, copy, ID, mapping and history limits apply independently.

A 15-second decoder deadline marks work retired; it cannot interrupt synchronous
JavaScript. A monotonic deadline also guards late completion before native work.
Retired parsers and their retained units stay counted until actual completion.
Late candidates never insert. Parser logical counters are not process RSS or a
bound on every private tokenizer instruction.

## Recovering a refused paste in a host

After `npm ci --ignore-scripts`, run `node scripts/prepare-sdk-tests.mjs` to build the workspace and fixture packet. Start `node scripts/workspace-server.mjs` and open
[the local host](http://127.0.0.1:4174/clipboard?recovery). Paste rich content
containing a remote image. A browser may expose different formats, so
`npx playwright test -c playwright.clipboard.config.js -g OSR-386` also
exercises this path with controlled strings in all three engines.

The [example panel](../examples/clipboard-recovery/panel.mjs) gives the author
two keyboard actions. **Keep original** takes ownership and shows complete
representations as local, selectable text. HTML stays inert. **Discard** releases
the slot. Both actions allow another paste. Neither retries a command. When
publication is uncertain, check the document before pasting again. Keep the
panel outside the editable surface and give each mount its own chapter label.

```js
import { createPasteRecovery } from './panel.mjs';

const panel = createPasteRecovery(appSidebar, chapterLabel);
const mounted = mountEditor({
  element, editor, renderers,
  clipboard: {
    codec,
    onPasteResult: panel.onPasteResult,
    onPasteRecoveryReady: panel.onPasteRecoveryReady,
  },
  onRecovery: handleDocumentAndImeRecovery,
});
panel.bind(mounted);

// When this chapter closes, hand off its own receipt before opening another.
function closeChapter() {
  const receipt = mounted.destroy();
  void panel.retire(receipt.clipboardRecovery);
  return receipt;
}
```

Use `clipboard.onPasteResult` for ownership. A diagnostic in `onRefusal`
alone cannot tell the host when to offer a choice. Give the panel exclusive
ownership of `takeRecovery()` and `releaseRecovery()`. Any existing Angular
observer can report the outcome status but must leave the slot alone. Document recovery and IME
composition use `onRecovery` and the separate `receipt.recovery` packet.

| Paste outcome | What the host does |
| --- | --- |
| `retained` | Offer a choice. Until then the first capture blocks new pastes. |
| `pending` | The decoder still owns the data. Wait for `onPasteRecoveryReady` or teardown. |
| `none` | Leave any existing choice intact. A blocked retry supplies no new capture. |

Since 1.6, a host can use the optional `clipboard.onPasteRecoveryReady` callback
to remove its polling timer. `onPasteResult` still runs once per reported attempt.
For a pending refusal, save that outcome. When the decoder actually settles and
the capture is available, the readiness callback receives **the same frozen
object** once. Compare by identity. Its original `recovery` field stays
`'pending'`. The signal does not carry the source text or retry the command.
The author can now choose whether to take or discard the capture. An incomplete
capture can be ready even when the retained text length is zero.

A mode change or document replacement can cancel the paste before its deadline.
Check `recovery` even when the first failure code differs from
`dom.clipboard_timeout`. A late candidate cannot edit the replacement. Recovery
keeps the original target. Keep the decision with the original chapter.
The outcome records why the paste stopped. The recovery also records how the
decoder finished. If it throws after the timeout, the outcome still reports
`dom.clipboard_timeout` and `takeRecovery()?.reason` is `decode_failed`.

No readiness signal is sent for immediate refusals, after someone takes or
releases the slot, or after destruction. A decoder that never returns keeps the
slot occupied. On teardown, use `destroy().clipboardRecovery` instead. A pending
transfer reserves the original for its completion promise.

For Angular, create one [chapterPaste](../examples/clipboard-recovery/angular.ts)
per directive with the options above, including a codec, and an app-owned sidebar.
Bind its options and save the ready handle.

```html
<div [kwEditor]="chapter.options" #host="kwEditor"
     (editorReady)="chapter.ready(host)"></div>
```

Call `void chapter.close()` on teardown. The directive can already have cleared
its handle by then. The saved handle returns the same destroy receipt. A pending
transfer completes in the old panel even if another chapter has opened. Do not
reuse a panel across tabs or replace the document underneath an outstanding
paste. Retire the old mount on a chapter change.

The example holds data in page memory only. Closing the page loses unsaved
copies. Keep captures, DOM text, clipboard metadata and recovery packets out of
logs and analytics. The browser tests use synthetic strings and check that the
example's observations exclude the refused text.

## Corpus ownership and verification

The unchanged `contracts/kwdj/v1` fixtures own conversion literals and diagnostic
order. The TS decoder owns conversion; native profile validation owns admission;
actual SDK2 WASM and mounted fixtures own their respective execution stages.
Future presentation providers keep separate pending stages.

The frozen OSR-45 ledger retains its seven historical `clipboard_pending`
memberships. OSR-47 adds the seven CB13 conversion rows per engine without
rewriting that ledger. Every accepted corpus candidate uses an actual packaged
SDK2/sealed WASM **headless** session; this does not establish mounted corpus
presentation. DOC-029 poetry and DOC-030 table presentation remain pending.
DOC-031/033 have no conversion candidate and dispatch no native insertion.
The separate native corpus test checks the five accepted unchanged KWDJ literals.

| Fixture | Conversion outcome / diagnostic codes | Admission/presentation boundary |
| --- | --- | --- |
| DOC-028 | candidate, none | literal prose; native and WASM insertion |
| DOC-029 | candidate, none | canonical poetry; native/WASM, poetry presentation separate |
| DOC-030 | candidate, none | nested rich forest including table; native/WASM, table presentation separate |
| DOC-031 | refusal: unsupported_semantics | no native insertion candidate |
| DOC-032 | candidate: rich_branch_rejected, plain_fallback_used, unsafe_url_rejected | independent plain fallback; native/WASM insertion |
| DOC-033 | refusal: media_item_forbidden, remote_image_forbidden | no native insertion candidate |
| DOC-034 | candidate: editor_metadata_ignored | allowlisted visible content; native/WASM insertion |

All table diagnostic names have the `clipboard.` prefix. Stage availability is
not an acceptance PASS. `npm run test:clipboard` runs focused Node and three-engine
mounted measurements after a coherent build; native tests also run in the Rust
workspace checks. Installed Chrome/Safari clipboard/input observations have a
separate mandatory protocol and receipts. Controlled writers/events are labelled
and do not establish OS clipboard behavior. The parser build manifest records
published dependency versions, original licenses, graph inputs/outputs and
raw/gzip hashes separately from runtime no-fetch/browser proof.
Current invocations write `artifacts/clipboard/browser.json` and per-case JSON
observations under `artifacts/clipboard/browser-results/`. Their source/build
pins and original exits must be joined to the final revision; historical or
development observations do not establish final-current-source acceptance.

HTML drop remains the existing OSR-44 explicit refusal, with no DataTransfer body
reads. Native block Move uses its existing independent route. Clipboard adds no
publish, deploy, provider, mobile or collaboration behavior.
