# Fixes after the check of round 3, task 3 of spec 0027

Branch feat/typeset-page-rust-side, head 9160efc (pushed, gate green; it holds one docs commit of mine on top of your e339ec0). Same rules as before: test first (a red assertion, committed before the fix), small commits by topic, break each new test once, no attribution, no push, no gate, no release build, no new dependency, page modules without Tauri. Check each claim in the code before you change anything.

Points 1 to 15 of round 3 hold. The user asked to fix all eight findings below and to have one more review after that. Each round so far fixed its list and broke a rare neighbour, so this time part 0 looks for the neighbours before the reviewers do.

## 0. A matrix of fragments

Write a test that builds notes from fragments and runs every rule of the sweep over each, with `#[ignore]` when it is too slow for the gate (more than about 10 s), and then with a small fixed choice of its notes in the normal sweep.
- Fragments: a paragraph of several full lines, one short line, a numbered heading, a nested list, an enum, a display equation, one that starts with a fraction, one with `cases`, an image on its own line, a figure with a caption, a table with cells of different height, a paragraph that ends in a footnote, a centred line, an indented `#block` with a blank line in it, `#line(length: 100%)`, `#include` of a file with one line, a bare URL in a sentence, a compound word that breaks at its hyphen, a line that ends in `\`, two blank lines, `#pagebreak()`, and `#colbreak()` for the two column layout.
- Notes: every ordered pair with one short line before, between and after, in one column and in two (`#set page(columns: 2)`). Pairs with a break also with nothing before and nothing after.
- Rule 8, new: while a move stays in its column, the x it returns is the x it was given.
- Rule 9, new: two blank source lines that follow each other never have the same place, unless the page has no room below.
Let it show the points below red where it can. Fix what it finds when an ordinary note meets it or the fix is one condition. Name the rest in the report, each with its note, instead of growing the code for it. Do not weaken a rule to make it pass without saying so.

## Points

1. **Cost (major).** `exact` trims the source range of every ending letter to see whether it is white space, so 900 KB of spaces are read once for each time they are drawn. Use the rule of `make_lines` (`run.gap`, or the letter's own bytes for a text node), as one helper on `Sheet` for both.
2. **The kept x in two columns (major, criterion 22).** `#set page(columns: 2)\nWzor:\n\n$ E = m c^2 $\n\n<full lines>\n`: Down from 22, then Down with the returned x. The first step returns the x of the equation, because two lines that do not overlap count as two columns. The kept x is replaced only when the step really changed column (the `other_column` answer, or different runs).
3. **A click under the text (major, criterion 19).** `aaa\n#pagebreak()\n#include "part.typ"\n`: a click under `aaa` answers the end of the note, since lines with no letter of the note are dropped. For the "is anything drawn later" question every letter outside furniture counts, whatever file it is from.
4. `blank_left`: `#text(size: 12pt)[Wzor:\n\n$ E = m c^2 $\n\nDalej]`, the blank line after the equation starts at the equation. The overlap filter is only for a note with columns.
5. `other_column`: `#set page(columns: 2)\naaaa\n\n#colbreak()\ndddd\n`, Down from 27 (the blank line) goes to the end of the note, right is `dddd`. A caret with no line of its own uses the line already chosen for `run`.
6. Blank lines around breaks (`between`), one rule for all of them: the page is that of `prev`, or the first, plus the PAGE breaks between it and the offset, at most the last page; the line on it is the number of blank lines since the last break.
   - `#pagebreak()\n\n#pagebreak()\nb\n` at 13: page 1, not 0.
   - `a\n#pagebreak()\n\n\n#pagebreak()\nb`: the two blank lines are two places.
   - `#set page(columns: 2)\na\n#colbreak()\n\n#pagebreak()\nb`: the blank line is on page 0. Its x is that of the second column when something drawn tells it, else the margin; do not compute column widths.
7. The `covers:` comments of some tests name the wrong criterion: tests of Up, Down, Home, End and of what makes a line are criterion 22 (not 20), a click on a letter, a ligature or a URL is 17 (not 16 or 20), the sweep is 17 to 22 (not 16 to 22). Go through all of them in page_map.rs and typst_engine.rs against the spec text.

## At the end

The same checks as before, both spike commands included, `git status` clean, debug `caret_ms` before and after. In the report: for each point the test commit and the fix commit, or the evidence for a rejection; the red runs; the breaks; how many notes the matrix runs and how long it takes; everything it found, fixed or left.
