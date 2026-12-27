# Fixes after the full review of round 4, task 3 of spec 0027

Branch feat/typeset-page-rust-side, head 3e819dd (pushed, gate green). Same rules as before: test first (a red assertion, committed before the fix), small commits by topic, break each new test once, no attribution, no push, no gate, no release build, no new dependency, page modules without Tauri. Check each claim in the code before you change anything.

The matrix worked: the reviewers found no new fault of the kind it looks for. They found older gaps that no rule of the sweep looks at. So part 0 again comes first, with rules and fragments for those. Release at 3e819dd: caret median 3.8 to 4.0 ms of a compile of 25 to 28 ms. Do not make it slower.

## 0. The sweep and the matrix

- Rule 5 becomes strict: a click on the left half of a drawn letter of direct text answers the offset of that very character. Find the right answer from the source text, not from the code under test: in these notes every word is unique, so the word under the click says where it is.
- Rule 10, new: a blank line's caret box overlaps no line and no picture of its column.
- Rule 11, new: a space typed at the end of any source line of the body moves the caret at the end of that line to the right.
- New fragments: a table whose last cell is shorter than another one of its last row, `#outline()`, a quote with an attribution, a figure with its caption on top, a line that ends in `*bold*`, one that ends in inline code, one that ends in inline math.
- New heads for the notes, besides one and two columns: `#show "<word>": strong` with a word that stands in the middle of a paragraph fragment, `#show regex(" [aiouwz] "): it => it`, and a plain `#set page(margin: 2cm)`. Not the full product: one head with each fragment alone and between two short lines is enough.

## 1. Where a drawn letter is in the source (major, criterion 17)

`#show "Typst": strong\nKurs Typst na wydziale\n`: a click on the `w` of `wydziale` answers 26 (right is 36); the first sentence answers 23 for a click at x 75, 100 and 125. The caret of 36 to 44 is at the end of the line. What is typed after such a click goes elsewhere in the note. The same with `#show regex(" [aiouwz] ")`, a common rule for Polish. And in one paragraph of 68,000 bytes a click on the last word answers 1, since Typst's offset in a span is a `u16` that turns into 0.

Cause: `part` adds the offset in the span to the start of the node and never checks that the source holds that text there. A text show rule cuts the node into pieces that all count from 0 (typst-realize `slice_textual`).

Rule to build: the source text decides, the offset in the span is only a hint.
- Work on a segment: neighbouring glyphs of one text item with one span. Its text is known (`text.text`, the glyph ranges), and a glyph's place in it comes from its own range, not from the span's offset.
- Expected place: the node's start, plus the base of the current piece, plus the hint. Take it when the source holds the segment's text there and it is not before what this drawing of the node already covered.
- Else look for the text in the node from the last covered end on, and then from its start (the node is drawn a second time, as in an outline).
- Recased text (`#upper`, `#lower`, small capitals): compare without case, character by character, and map by character when the numbers of characters agree.
- Not found: the letter has no place of its own. A click on it answers as text made by code does, with the code around it, or the nearest place that is known. Never a made up offset.
- Bound the search: charge the bytes looked at to a budget, and past it a letter has no place.
- One mapping for all lookups, made once in the `Collector`. The click must not map a second time on its own: let it take the letter from the sheet.
Test exact offsets: both rules above, two matches in one node, a heading with a match that is also in the outline, the long paragraph at its first, middle and last word, `#upper[zażółć gęślą]`, `#lower[İAB]`. The test that only checks for no panic (`replaced_or_recased_text_answers_every_lookup_without_a_panic`) stays and gets the offsets.

## 2. A blank line below what a call drew (major, criterion 18)

- `#table(columns: 2, [raz \ dwa \ trzy], [b])\n\n`: the caret at the end is at y 102, on the line `trzy`. Right is below the table.
- `#outline()\n\n= Jeden\n\n= Dwa\n\n= Trzy\n` at 11: y 104, over the entries. Right is between the last entry and `Jeden`.
- The same with a caption on top and with a quote's attribution.
A blank line counts from the lowest line or picture, on the page of the last one, among: what the outermost call that holds the previous neighbour drew, and what was drawn after the previous neighbour and before the next one (the entries of an outline have the spans of the headings). Footnotes and furniture stay out.

## 3. Spaces after a hidden closing marker (major, criterion 18)

`*abc*   `, and the same after inline code and inline math: every offset after the marker has the same x. Typing a space after bold text shows nothing. `after_written` adds the width of the spaces only when something else was drawn past the letter; add it always, inside the page.

## 4. Cost

- `OpenList::new` copies the spans of all items for each start tag, one budget unit each. In a nested `repeat` with a long list that is hundreds of thousands of copies. Keep the content (a reference count) and the index of the next item, and read one span when a body asks.
- `same` in `line_beyond` finds an index by `position` inside a filter. Let `column` enumerate the lines and pass the index.

## 5. Small ones

1. `other_column` answers in a note without columns: `#table(columns: 2, [raz \ dwa \ trzy], [b])\n`, Down from `trzy` goes up to `b`. Only when `columned`.
2. `crossed` is true after an uneven table in a note with columns, though the column did not change. A line found through `under` that overlaps the current line did not cross.
3. `higher` compares tops of carets: `maly #text(20pt)[Duzy]`, Down from 1 stays, right is the end of the note. Compare baselines.
4. `#set page(margin: 2cm)\n\n`: the caret of the empty page has the default top (y 71). When the page rule of the note gives `margin` as one plain length, or a dictionary with plain `x`, `y`, `rest`, `left`, `top`, use it for `top_left` and `column_left`. If that is not small, leave it and say so.
5. `#show: columns.with(2)` is not seen as columns: go down to the first identifier of the callee.
6. Selection (criterion 25): one rectangle spans everything between the first and the last selected letter of a line. `#let v = [A]\n#v keep #v` with the `A` selected lights `keep`. Close a rectangle where a letter of the note that is not selected lies between, and take the share of a ligature that is selected.
7. `page_rects` cuts the pages at the 32 of the picture answer without saying so. It has its own limits: take all the pages asked for, or answer the error.
8. Home and End right after an inline picture that ends a line (`Ala #image("a.svg")`) stay where they are. Use the line that holds the picture, if that is small.

## Left for the pull request, do not touch

Retries against the answer's pixel budget; a page that keeps starting from a later try; `settled: true` of the prototype page; the x of a blank line between a column break and a page break; the limits you named in earlier reports.

## At the end

The same checks as before, both spike commands included, `git status` clean, debug `caret_ms` before and after, the full matrix once with the new fragments. In the report: for each point the test commit and the fix commit, or the evidence for a rejection; the red runs; the breaks; everything the sweep and the matrix found, fixed or left; what changed in earlier assumptions.
