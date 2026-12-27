# Fixes after review round 1, task 3 of spec 0027

Branch feat/typeset-page-rust-side, head b71bc37. Same rules as before: test first (a red assertion, committed before the fix), small commits by topic, break each new test once, no attribution, no push, no release build of your own, no new dependency, page_map.rs without Tauri. Check each claim in the code before you change anything; when the code disproves one, do not change it and give the evidence in the report.

There is one more review round. Think each part through against real notes (wrapped and justified paragraphs, two columns, headings with numbers, lists, references, page headers, page breaks), not only against the example in the finding.

## A. The line model in page_map.rs (findings 1, 3 to 9, 11 to 13)

These are one problem: a page line is built from note letters alone, by distance. Rework `make_lines` and what reads it (`ends`, `stops`, `step`, `nearest_end`, `page_rects`, `line_left`) around these rules, instead of patching each case.

1. **What is on a line.** Generated letters (a reference's text, heading and item numbers, list markers) and images take part in building lines and widen their bounds, but are never stops or ends. A line with no letter of the note is dropped at the end.
2. **Who joins a line.** In drawing order:
   - The baseline limit is 0.6 of the larger size only for letters beside the line; when the letter overlaps the line horizontally, it is 0.6 of the smaller size (so `#text(30pt)[Tytuł] \ Autor` is two lines, and a superscript still joins).
   - A letter joins the line last written to across any gap to its right (justified text, `#h(1fr)`), except a gap that is a column gutter (see below).
   - It joins an earlier line only when everything drawn since then on other lines lies inside the gap between that line and the letter (an inline fraction and what follows it). When lines below were started in between, it is another column: not the same line. This replaces the 1.5 size rule, which merges columns with a narrow gutter (A5 with two columns, 14 pt text) and splits a line at a wide reference or image.
   - For the case the drawing order cannot tell (one line in each column), use what the frames say if they say it (each column is its own frame in typst-layout `flow/compose.rs`); if not, keep a gap limit there and say so.
3. **The hyphen Typst adds at a line break** (typst-layout `inline/shaping.rs`, `push_hyphen`: `range: pos..pos + text.len()`, text `\u{ad}` or `-`): its span resolves to the first letters of the next line. When the glyph's text is not what the source holds at that place, it stands for the empty range at that place. End on that line gives N with the place at the hyphen's right edge, Home on the next line gives N with the place at the left of its first letter, and `near` tells the two apart in `page_caret`. Selecting the next line does not light the hyphen.
4. **Page headers, footers, backgrounds and foregrounds** (`ArtifactElem` tags with `ArtifactKind::Header`, `Footer`, `Background`; typst-layout `pages/run.rs`): their lines are no target for moves, for the nearest end or for neighbours of a caret place. A direct click on their text still answers with the code that made it. Mind that the same artifact tags wrap other things (`ArtifactKind::Other`, line numbers).
5. **Ends and stops take direct text first.** On a line that mixes direct text with text made elsewhere (`#uwaga[x]` that draws `Uwaga: x`, a line that ends in `#name`), Home and End, up and down, and a click beside the line give an offset in direct text of that line, or the offset right before or after the call that is written on it, never one inside a `#let` body elsewhere in the note. A line with no direct text at all keeps today's rule.
6. **One drawn piece of one expression is one thing.** Neighbouring glyphs with the same source range (`#lorem(5)`, `#imie` holding a string, a recased `ß`) count as one occurrence: its left edge is the first glyph's, its right edge the last one's. End on a line that ends in such text is at its right edge.
7. **Up and down stay in their column.** Take the nearest line above or below among those that overlap the current line, or the kept x, horizontally; other lines only when there is none on the page. Then the next page. Going down from the last line of column 1 leads to the first line of column 2 when that is where the text goes on, else to the next page: choose the simple rule that follows the drawing order, and state it.
8. **The current line** of a move is the line of the letter the caret was derived from, not one searched by distance, so Home works after any number of trailing spaces.
9. **Nearest end** compares the real distance to a line's box (both directions), so a click in column 2 does not pick column 1.
10. **An empty heading** takes a number as its own only when it is close to the heading's own x.

## B. Caret places in page_map.rs (findings 2, 8, 10)

1. `between` and `on_empty_line` take neighbours from direct text drawn in the body of the page only, never a letter from a `#let` body, a header or a footer. Fall back to others only when there is no direct text at all. Test: `#let uwaga(b) = [Uwaga: #b]\n\nAla\n\n#uwaga[x]\n` at 28 (the blank line above `Ala`), and a note with a page header over three pages.
2. An offset right after something generated or an image written in the line (`patrz @a`, `Ala #image(..)`) is at the right edge of what it drew, not before it.
3. After a page or column break the caret is where the text will go on: `aaa\n#pagebreak()\n` at 17 is at the top left of page 2, and the blank lines before `bbb` after a break are above `bbb`, on its page. Decide it from the page the neighbours are on and whether code with a break lies between, not from the name `pagebreak` alone (a `#pagebreak(weak: true)` at the end draws no page).

## C. Bounds on what a note can ask for (security 1, 2, finding 14)

1. The walk expands frames that Typst shares (`repeat` inside `repeat`): 100,000 glyphs in the document can become 10^8 items and end the process. Count while walking, over the whole document, and stop at a fixed budget (a named constant, about a million letters; say how you chose it). Past it, lookups find what was collected and nothing more; they never fail. Make a letter small: what a run shares (transforms, font metrics, size, node) is stored once per run and the letter holds its x, width and byte range.
2. The click walk borrows shapes and curves from the document instead of cloning them, tests while it walks instead of collecting first, and tests clips on the way down instead of copying the list of clips for each item. Refuse the stroke test above a fixed number of curve segments.
3. `marker` scans the whole page for each empty item, `headings.iter().find` and `in_code` scan for each letter: index the generated letters by baseline once, look headings up by offset, and compute the code range once per node range.

## D. Offsets of a note with a BOM (engine finding 1)

typst-kit strips a UTF-8 BOM before it builds the `Source`, but the page counts it (files::read_note keeps it). One coordinate system: the page's. Offsets that go out are shifted by the 3 bytes and offsets that come in are shifted back, at one place for all lookups, the caret and diagnostics of a typeset (note file only) and the failed compile path. `render_note` is not part of this. Test both paths with `\u{feff}Zażółć ...`.

## E. Pictures in page_pixels.rs (engine 2, 3, 4; security 4)

1. Count, and where the budget says so evict, after every try, failed or not, so four tries never hold four times the limit. Count the pixels really drawn against the answer's budget.
2. Skip a try whose clamped density was already tried. When the page holds a picture that a later try drew, start the next drawing of that page from the same try, so typing on such a page renders once, not twice. A whole picture starts from the first try again.
3. A tile under one pixel is not "too large": let the guard tell "nothing to draw into" from "over the limit" and answer with the renderer reason.

## F. The shown document (engine 5, 6, 7)

1. Compare folders without regard to case and to `/` or `\` (the rule of `settings::same_folder_path`, but page modules must not use settings.rs: the spike has only a stub of it). Both for the drop and for the closed map.
2. `close_folder` runs on every path once the root has changed, also when the baselines lock is poisoned.
3. A typeset whose folder closed meanwhile answers `Err(StaleRevision)`, after it has put the world back, instead of pages that every lookup then refuses.

## G. Commands (security 3)

1. `page_hit`, `page_caret`, `page_move` and `page_rects` run in `spawn_blocking`, as `page_pixels` does.
2. `page_rects` takes at most a fixed number of ranges (say 4096, a spelling check of a visible page needs a few hundred) and stops at a fixed number of rectangles. More than that is an error, not a cut.

## Performance

Measured in release on the heavy fixture, 240 letters at each of three places, on a machine that was not calm: compile median 36 to 48 ms, caret median 16 to 20 ms. The caret costs about 40% of a compile. In the app window the whole of a letter is 66 ms (criterion 53), and the Slint gate (spec 0028, D1) holds the page to that number, so the caret must become small: aim at a tenth of the compile or less.

What to change, all of it follows from C1:
- `Walk::frame` looks a span up twice for every glyph (`spans.origin(span)`, then `spans.node(span)`), each a SipHash lookup and a `Range` clone, and `Item` is about 190 bytes with an `Arc` clone of the clips. Look a span up once per run, or once per change of span inside a run, and store what the run shares once.
- `index` puts every node of the note into a `HashMap`. Span numbers grow in source order, so a sorted `Vec` with binary search needs no hashing. Check that this holds after an incremental edit (`Source::edit` renumbers), or sort.
- `exact` and `between` visit every letter of the document and collect three lists. That is fine once letters are small; do not add a second full pass.
- Build lines only for the pages a lookup needs (a `OnceLock` per page): the caret of an offset that a letter answers needs no line at all.

Do not build in release: it takes 16 minutes of the whole processor. Use the debug `caret_ms` of the ignored test (about 160 ms now) and bring it to 40 ms or less; I measure release afterwards. If one part cannot get there, say which and why.

## At the end

The same checks as before, both spike commands included, `git status` clean. In the report: for each number above (A1 to G2) the commit, or the evidence for a rejection; the red runs; the breaks; assumptions that changed.
