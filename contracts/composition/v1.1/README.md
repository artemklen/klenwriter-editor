# Composition 1.1 · verified Backspace after commit

OSR-404 adds two cases to [the ordinary gesture boundary](../v1/state-machine.md#explicit-ordinary-gesture-boundary).
The base tree is `b32da967d8e4c302bf02cc991f899253df799ed7`. The v1 files, oracles and refusal cases remain frozen.
This policy concerns browser input after a completed composition. It adds no wire format or host option.

## Navigation to the current caret

End at the end of a line invalidates selection bookmarks and typography reversal even when the caret stays put.
With no selection change to publish, this used to invalidate the next ordinary key as well.
For a committed generation only, the owner may account for a single trusted, unmodified navigation key
at its matching release. Require the exact intent transition from the accepted serial, editable focus,
no outstanding permit or submission and fresh equality of the full stamp, context, collapsed directed
selection, DOM selection and accepted fingerprint. Intervening invalidation cancels this check.
Navigation cannot grant an edit or revive a bookmark or raw restoration.

## Deletion range in a basic renderer

Chromium can report the interval to delete in a trusted `deleteContentBackward` event even with the actual
selection collapsed. For a completed, changed ordinary native mutation in a renderer without typed input,
admit one such range only with a fresh trusted plain Backspace permit, matching native state, editable
focus and full accepted correspondence. Both endpoints must map to the same owned text leaf, the
nonempty interval must end at the accepted caret and fit the existing 12-byte input-region limit.
Check that interval against the current native text, marks, attributes, presentation and owned DOM.
Only the existing native Backspace operation decides what to delete. Never submit the browser range
as a selection or use event data as document text.

The typed and literal result paths keep their own checks. Untrusted events cannot use the new range
rule. A mismatched target, stale serial, changed document, unmatched or duplicate input still requires
recovery. An active, settling or queued composition cannot use either extension.

## Expected observations

In a plain paragraph containing `cats`, commit 猫 at offset 4. Expect `cats猫`, caret 5, one history entry.
With and without an intervening End, one Backspace produces `cats`, caret 4 and a second history entry.
Undo restores `cats猫` with the caret at 5. Focus stays in the editable host.
These expectations precede the runtime change. Controlled composition and browser protocol input
are distinct from physical keyboard testing.
