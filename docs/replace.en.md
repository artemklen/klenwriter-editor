# Replace in a chapter

[Русский](replace.md)

Enabling [Find](find.en.md) with `find: true` or a `UiFindOptions` object also enables Replace. If the host omits this option, the editor hides both fields and leaves keyboard shortcuts, the document and undo history unchanged.

## Replace one match or all matches

Open **Find**, enter a search term and type the new text in **Replace with**. Leave the replacement empty to delete a match. The new text inherits the formatting at the start of the match, including bold, italics and ordinary links, just as if you typed there.

Click **Replace** or press Enter in **Replace with** to change only the current match. Find advances to the next match and wraps to the first remaining match after the last one.

Click **Replace all** to change each unprotected match in the original text once. The editor reports the count in a live region, such as “Replaced 2”, and searches again. Any new matches wait for the next command. For example, replacing `ab` with `b` in `ab aab` produces `b ab`. The new `ab` formed where the text joined stays in place.

After an edit, Undo or Redo, the editor refreshes matches before replacing text. If no matches remain, the bar shows an empty result and leaves the document intact. If the host switches chapters while you hold the mouse button down, review the matches in the new chapter and click again.

Replacing a match removes line breaks (Shift+Enter) inside it. Breaks before, after or between separate matches stay in place. Replacing a split word with the same word removes the break and preserves the formatting of each part. Undo restores the exact text and line break together.

The count includes only matches that changed. Text that already matches the replacement keeps its formatting. If nothing changed, the bar says “No changes” and the editor adds no undo step.

One Undo reverses a single replacement or the entire **Replace all** operation. Redo reapplies it. Ctrl/Cmd+Z in the find bar invokes the same document Undo.

## Preview a chapter-wide replacement

Focus **Replace with** or **Replace all**, or hover over **Replace all**. An empty replacement previews deletion. The summary counts matches that will change, protected matches, matches that already have the requested text and the affected text nodes separately. For example, 1,500 matches in one text node fit within the limit. If the operation needs 257 nodes, the preview warns that Replace all is unavailable.

The editor checks the same command it will apply, without changing undo history. Until the bar closes, the preview updates with the query, case setting, replacement and document. If any of these change while you hold the mouse button or Space, release it and activate the button again. Holding Enter on **Replace all** confirms only one batch. When a CMS resets Find on chapter changes, reopen the bar in the new chapter.

## Protected text and limits

A match is protected if any part touches a `reference_link`. **Replace** reports “Skipped 1”, advances exactly one match and keeps focus in **Replace with**. For example, if the first “cat” in “cat cat” is a protected link, press Enter once to skip it and again to replace the second “cat”. Holding Enter counts as one press.

If every match is protected, automatic advances stop after one full pass. In **Replace with**, press Shift+Enter or Shift+F3 to go back, or F3 to go forward. Manual navigation starts a new pass. Skipping leaves the text and undo history intact. **Replace all** still reports the total number skipped.

Each command runs in one transaction that can change up to **256 text nodes**. Several matches in the same node count as one edit. A change of formatting within a single word can split that word across several nodes.

If a command exceeds the limit or would split a grapheme cluster, such as a letter and its combining accent, the editor rejects the entire transaction. The document and undo history stay unchanged. For an over-limit request the find bar explains the 256-node limit and suggests narrowing the search or replacing individual matches. Skipped protected matches do not count toward the limit.

The replacement buttons are disabled in read-only mode and when the editor is off. The bar explains why with “Replace is unavailable: read-only” or “Replace is unavailable: editor is off”.
