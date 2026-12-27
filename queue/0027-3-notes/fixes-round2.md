# Fixes after review round 2, task 3 of spec 0027

Branch feat/typeset-page-rust-side, head 87a3d5c (pushed, gate green). Same rules as before: test first (a red assertion, committed before the fix), small commits by topic, break each new test once, no attribution, no push, no release build, no new dependency, page modules without Tauri. Check each claim in the code before you change anything; when the code disproves one, do not change it and give the evidence in the report.

Your round 1 fixes hold: the engine and command part was approved, and the caret is down to 3.0 to 3.4 ms in release (from 16 to 20). Keep it there: no second full pass over the letters, no lines built for an offset that a letter answers.

The user allowed one more review, limited to these fixes. So prefer one clear rule over a patch for each example, and then test the rule on a whole note (section 0).

I reproduced A to H with a throwaway test on 87a3d5c. The numbers are from that run. `a.svg` is 200 by 150 pt.

## 0. A sweep over one real note

Besides a test for each point, add one test that walks a realistic Polish note, with `#set text(lang: "pl")`, a narrow page (so many lines wrap), numbered headings, a nested list, an enum, an inline and a display equation, an image on its own line, a figure with a caption, a footnote that ends a paragraph, a centred title, a bare URL, a compound word with a hyphen that breaks at a line end, a forced line break, blank lines, a page break in the middle and a blank line at the end. Check these rules, not fixed numbers:
1. Every offset of direct text has a place inside its page.
2. Outside footnotes, places go forward with the offset: never to an earlier page, and on one page never up by more than a line's height.
3. Down, repeated from the first offset and feeding `place` back as `near` and `x` back, ends at the end of the note, never repeats a place, and meets every body line in reading order. Up from the end does the same the other way.
4. Home and End stay on the line they start from, and Home after End (and End after Home) as well.
5. A click at the place of a caret answers with an offset whose place is the same.
Every break of a rule that the sweep finds is a finding of this round too: fix it, or give the reason why the rule does not hold there.

## A. A break after a typed hyphen (page_map.rs, `ends`, `stops`, `exact`, `choose`)

1. For Polish and other languages Typst repeats the hyphen at the start of the next line (typst-layout `inline/line.rs`, `should_repeat_hyphen`), and gives that glyph the position of the END of its own line. `part` makes it the empty range E..E there, so Home on `czerwony ...` gives E (121 instead of 107 in my run), and so do a click left of the line and up or down at the margin. An added hyphen at the start of a line is no stop, no end and no answer of `exact`: Home gives the first letter, with the caret after the repeated hyphen. One way to tell them apart without lines: after a start hyphen the next letter drawn starts before its offset; after an end hyphen it does not.
2. `exact` always prefers a letter that starts at the offset over one that ends there, whatever `near` says, and `choose` measures to the middle of a letter. At a break with no space (after a typed hyphen, a slash, inside a URL) Up from the lower line gives N at the end of the upper line, and the next Up starts from the lower line again: it is stuck. With `near`, take the starting, inside and ending letters together, and compare the distance from `near` to the caret each would give (0 when `near` is in that caret's box). Without `near`, today's order stays.

## B. Footnotes (`between`, `after_written`)

`Zdanie.#footnote[Zrodlo.]\n\nDalej\n`: at 25 (right after `]`) and 26 (the blank line) the caret is at y 763 and 775, in the footnote. It belongs right of the marker in the text line, and between the two paragraphs. Letters written inside a `footnote` call are neighbours only for an offset inside that same call.

## C. What a call draws on a line of its own (`between`, `on_empty_line`)

`Tekst\n\n#image("a.svg")\n\n`: at 7 (before `#`) and 22 (after `)`) the caret is at the end of `Tekst`; at 23 and 24 it is over the image. Right: 7 at the left edge of the picture and 22 at its right edge, both as high as a text line and at its bottom; 23 and 24 on the lines below its lower edge, on its page. A picture whose source lies between the previous letter and the offset is the previous neighbour, and one after the offset can be the next. Do the same for a shape a call draws there (`#line(length: 100%)`, `#rect(..)`) when it costs little; else say so.

## D. The left edge of a blank line (`on_empty_line`, `line_left`)

`Wzor:\n\n$ E = m c^2 $\n\nDalej\n`: at the two offsets after the equation x is 319 and 276, right is 70.9. The same after a caption and after `#align(center)[..]`. The left edge of a blank line is the left edge of its column, never that of a centred line. Suggested: the left of the next line when it is direct text of the body lower on the same page; else, when no body line of the page lies wholly left of the previous one (so it is the first column), the page's margin as `top_left` finds it, or the smallest left edge of the direct body lines when there is no margin tag; else the smallest left edge of the lines that overlap the previous one. Test: the equation in the middle and at the end of a note, a centred title and then nothing, a blank line after a list, the second of two columns.
Also check the height of a caret there: 7.7 and 8.8 pt come from the size of the last math letter. Take the size of the body text.

## E. Up and down skip a centred line (`line_beyond`)

`a\n\n#align(center)[middle]\n\nb\n`: Down from `a` lands on `b`, and Down from `Wzor:` above skips the equation. Suggested rule: split the body lines of a page into runs, in drawing order; a run ends when the next line goes up by more than a row. A line in the direction of the step is a candidate when it overlaps the current line or the kept x, or when it is of the same run as the current line. Then the nearest by height, and at one height the one least aside, as today. Test also a table with cells of one, two and three lines, and two columns with a centred line in the first.

## F. A click on a page with no line of direct text (`nearest_end`)

`aaa\n#pagebreak()\n`, page 2, and a note that is only `#set text(lang: "pl")\n`: the answer is none. Criterion 19 asks for the end of the note. When no later page has a body line, answer the end of the note; else the end of the nearest earlier line, else the start of the next one. The test `a_page_with_no_note_text_answers_nothing_except_the_empty_note` fixes the old rule: change it.
Below the text, `max_by_key(first)` picks an empty list item, because those letters are pushed last (`a\n\n- \n\nb\n#pagebreak()\nc`). Take the lowest line of the last run.

## G. A bare URL (`index`, `part`)

`Zobacz https://typst.app teraz\n`: the whole URL is one occurrence, so a click in its middle answers with its end (24). `SyntaxKind::Link` in markup draws what is written, so its glyphs count like those of a text node. Check the offset in the glyph's span first, and the case where a link is drawn with other text.

## H. A panic on a very long line

`#set page(width: auto)\n` and 40,000 times `ó`: `text.text[glyph.range()]` panics in `text_item` of the collector ("end byte index 65535 is not a char boundary"), since a glyph's range is a saturated `u16`. The probe has the same slice. Use a checked slice in both. A glyph whose place cannot be told takes no part in lookups. Never answer with a made up offset.

## I. The cost of a hostile note (security 1, 2, 3, 5, 6, 7)

1. `placed` and `in_furniture` scan every range for each run. Merge the ranges into sorted, disjoint ones once and use `partition_point`, as `in_code` does.
2. `Sheet::marker` copies every generated letter of a baseline for each empty body, and `source_line` is read once for each drawn body. Compute the end of the line once for each entry of `empty_items` and `empty_headings`, walk the marks without a `Vec`, and charge what is looked at to a budget (the walk's, or one of its own).
3. `stops` splits any alphabetic range into characters. For `#name` that is the whole identifier, for each occurrence. Split only letters of text nodes, and only up to 16 characters.
4. `space` in `make_lines` trims the whole range of a `Space` node for each letter. Note it once on the node.
5. In `Probe`, charge the segments of each curve that is tested to `left`, for fills and strokes.
6. `rects` bounds ranges and rectangles but not the work. Count ranges times letters looked at, and answer `TooManyRects` over a fixed number (2^26, say: 300 ranges on a full page are about 10^6).
A test for each where the count can be checked without a clock (a counter, a budget passed in); else say how you checked it.

## J. Small things that cost little

1. `broken_between` in `Lines::joined` compares with an offset in a `#let` body. Ask it only for letters whose run is `placed`.
2. A click on the right half of a heading number answers with the end of the heading. `Probe::met` answers nothing for a `marker` node, so `nearest_end` answers.
3. `aaa\n#pagebreak()\n#pagebreak()\n`: the end is on page 3, not 2. Count the breaks between, at most the last page.
4. When the walk's budget ran out, a click must not answer with an end of some earlier line: answer nothing. Change the test that accepts an offset before the letter.
5. page_pixels.rs: a whole picture of a page that is kept with the same hash and density starts from the try that drew it, so one hash and density stand for one picture.
6. typst_engine.rs: after a lookup or a drawing, check that the document is still the shown one (`Arc::ptr_eq`), else `StaleRevision`. A folder can close while `page_pixels` waits for the pictures. One helper for all five.

## Not to do

Recursion of `index`: in a debug build Typst itself overflows a 2 MB stack at about 2,700 nested terms, before `index` does. Letters hidden by `clip: true`, recased text whose length changes, the `settled: true` of the prototype page and the order of pages in `fill()` go into the PR as follow-ups.

## At the end

The same checks as before, both spike commands included, `git status` clean, the debug `caret_ms` of the ignored test before and after. In the report: for each point (0, A1 to J6) the commit, or the evidence for a rejection; the red runs; the breaks; what the sweep found; assumptions that changed.
