<!-- report 1, 2026-12-27T00:36:08.153Z -->

I read all of `page_map.rs` and traced it against the Typst 0.15.1 sources. I ran nothing: every result below comes from reading the code. Offsets are bytes. All findings are in `<main checkout>/.claude/worktrees/review-0027-3-r1/src-tauri/src/page_map.rs`.

## Findings

1. **page_map.rs:495-500 | major | The hyphen Typst adds at a line break claims the first two bytes of the next line.**
   - **Cause:** Typst builds the hyphen with `range: pos..pos + text.len()`, where `text` is the 2-byte soft hyphen and `pos` is the end of the line (`typst-layout` `shaping.rs:612-630`, `line.rs:171-176`). Its span is then looked up at `pos`, which is the next line's first letter. `spans.part(node, within, glyph.range().len())` turns that into a range of real letters.
   - **Scenario:** Take `#set par(justify: true)` and a word broken as `infor-` / `macja`, with N the offset of `m`. `ends()` picks the hyphen as the rightmost letter.
     - End on the first line returns N+2, inside `macja`.
     - A click right of that line, or on the right half of the hyphen, also returns N+2.
     - Selecting `ma` on line 2 also highlights the hyphen on line 1.
   - **Fix:** Detect the inserted hyphen (the glyph's text is `\u{ad}` but the source at that place is not) and give it the empty range N..N, or treat it as generated. `exact` must then also let `near` choose between a letter ending at N and one starting at N. Otherwise End followed by Home jumps to the next line. Add a hyphenated test.

2. **page_map.rs:967-989, 1031-1073 | major | Caret places on blank lines use neighbours that are drawn somewhere else.**
   - **Cause:** `between` takes the letter with the nearest source offset, even when it sits in a `#let` body or a page header. With no `near`, `choose` then takes its last occurrence in the document.
   - **Scenario A:** `#let uwaga(b) = [Uwaga: #b]\n\nAla\n\n#uwaga[x]\n`, `caret(28)`, the blank line above `Ala`. `prev` is the space of `Uwaga: `, drawn below `Ala`. The `below > above` filter fails, so the caret lands under the last line of the note.
   - **Scenario B:** `#set page(header: [Notatki])\n\nAla…` over several pages, `caret(29)`. `prev` is the header's last letter on the last page, so the caret appears in the header area of the last page.
   - **Fix:** Skip letters whose `code_around` is some when choosing neighbours in `between`. Fall back to them only when no direct text exists.

3. **page_map.rs:1215-1230, 1249-1274, 1366-1375 | major | Home, End and clicks beside a line can jump into a definition.**
   - **Cause:** `ends()` takes the outermost letter, whatever its origin. `in_code` skips a line only when all of its letters are code.
   - **Scenario:** Same note as 2A, with `x` at 41. `step(42, LineStart)` returns 17, inside `#let uwaga` at the top of the file. A click in the margin left of that line returns offset 17 with code `(0, 27)`, so an empty-area click opens the overlay on the definition. A line ending in `#name`, where `#let name = [Ala]`, does the same for End. This breaks criteria 19 and 22.
   - **Fix:** In `ends()`, and in `stops()` for mixed lines, prefer letters of direct text.

4. **page_map.rs:1390-1425 | major | Up and Down enter page headers and footers.**
   - **Cause:** `away` considers every line on the page. `nearest_end` filters out lines of code, but moves do not.
   - **Scenario:** `#set page(header: [Notatki])` with three pages of text.
     - Up on the first text line returns an offset in 19..26, inside the `#set` rule, instead of the start of the line.
     - Down on the last line of page 1 lands in page 2's header at that same offset. The next `step` without `near` resolves it to the last page, so page 2 is skipped.
     - Shift+Down extends the selection up to the `#set` rule.
   - **Fix:** Mark letters inside page artifacts during the walk and leave their lines out of moves.

5. **page_map.rs:1405-1425 | major | Down jumps from one column to the other.**
   - **Cause:** The target height is the nearest baseline anywhere on the page. Horizontal distance only decides between lines within 2 pt of that height.
   - **Scenario:** `#set page(columns: 2)\naa\\\nbb\\\ncc\n#colbreak()\n#v(8pt)\ndd\\\nee\n`. From `aa`, `bb` is 14.4 pt lower and `dd` is 8 pt lower in column 2. 8 pt passes the 0.6 × 11 = 6.6 pt check, so Down goes to `dd`. Any heading or formula that puts the columns out of step does the same.
   - **Fix:** Prefer lines that overlap the kept x or the current line's column, then take the nearest baseline. Use other lines only when there is none.

6. **page_map.rs:635-642 | major | Two columns merge into one line when the gutter is under 1.5 × the text size.**
   - **Cause:** The default gutter is 4% of the text width (`columns.rs:68`). That is 18.1 pt on A4 with 2.5 cm margins and about 11.1 pt on A5. The join limit is 16.5 pt at 11 pt text and 21 pt at 14 pt.
   - **Scenario:** `#set page(paper: "a5", columns: 2)` with justified text at the default size. Lines at equal height join, so End in column 1 goes to the end of column 2's line. A selection rectangle also spans both columns. The existing test uses the short lines `zz` and `ab`, so it never reaches this case.
   - **Fix:** Do not join across a gap when other lines were started in between, or take the column regions into account. Test with full-width lines.

7. **page_map.rs:636-639 | major | A large line swallows the smaller line below it.**
   - **Cause:** The baseline limit is 0.6 × the larger of the two sizes.
   - **Scenario:** `#text(30pt)[Tytuł] \` followed by `Autor`. The baselines are 7.15 + 7.24 = 14.4 pt apart and the limit is 18 pt, so both become one line. Down from the title never stops on `Autor`, End on `Autor` goes to the end of `Tytuł`, and a selection draws one box over both.
   - **Fix:** Use the smaller size for the limit when the letters overlap horizontally, or require vertical overlap around the baseline.

8. **page_map.rs:630, 640, 1023-1025 | major | A reference splits its line in two, and the caret after it is drawn before it.**
   - **Cause:** The text of `@label` is built from `TextElem::packed` with no span (`heading.rs:245`, `reference.rs:353-358`), and `spanned` sets only the outer sequence. Its letters are therefore `Generated`, and `make_lines` skips them.
   - **Scenario:** With a numbered heading labelled `<a>`:
     - In `patrz @a oraz dalej`, `Section 1` leaves a gap of about 40 pt, over the 16.5 pt limit. End from `patrz` stops before the reference, and Home from `dalej` stops after it.
     - In `patrz @a` at the end of a line, the caret after the reference is drawn left of `Section 1`.
     - Inline images and boxes wider than the limit split the line the same way.
   - **Fix:** Let generated letters, images and boxes extend a line's bounds without becoming stops. For an offset right after such an element, use its right edge.

9. **page_map.rs:871-873, 919-920, 980-989, 1024, 1372-1375 | major | Text drawn from one whole expression is treated as a single letter.**
   - **Cause:** Every glyph of `#lorem(5)`, or of `#imie` holding a string, has the same range. `choose` takes the last glyph even when the caret belongs before the text, and `LineEnd` takes the first stop with the wanted offset.
   - **Scenario:** With `#let imie = "Zofia"`:
     - A line starting with `#imie jest`, caret before the `#`: it is drawn before the final `a`, not before `Z`.
     - A line `Mam na #imie`, End: the offset is right, but `place` is after `Z`.
   - **Fix:** Group adjacent glyphs with the same range into one occurrence. Use its first glyph for the left edge and its last for the right edge. In `LineEnd`, take the rightmost matching stop.

10. **page_map.rs:1062-1072 | major | After a page break the caret stays on the previous page.**
    - **Cause:** `on_empty_line` always counts down from `prev` and ignores a break between the two.
    - **Scenario:** `aaa\n#pagebreak()\n`, `caret(17)`. The document has a second page, but the answer is page 0, one line under `aaa`. `aaa\n#pagebreak()\n\nbbb` has the same problem on its blank line. The student inserts a break, sees the caret on the old page, and the typed letter appears on the next one.
    - **Fix:** When a page break lies between `prev` and the offset, place the caret from `next`, or at the top left of the following page.

11. **page_map.rs:1343-1346 | minor | Home does nothing after five trailing spaces.** In `ab     `, `caret(7)` is 13.75 pt past the line, over the `aside < line.size` limit of 11 pt. `current` is none and `step` returns `stay`. **Fix:** find the current line from the letter the caret was derived from.

12. **page_map.rs:1249-1267 | minor | A click between paragraphs in column 2 can pick column 1.** Vertical distance is compared first, so a column 1 line at that height (distance 0) beats a column 2 line 3 pt away. **Fix:** compare real distance, or prefer lines that overlap x.

13. **page_map.rs:567-578, 600-601 | minor | An empty heading can take its x from another column.** `marker` searches the whole page width, and `numbered` is true even for unnumbered headings. Typing `= ` in column 1 level with a bullet in column 2 puts the caret beside that bullet. **Fix:** accept only a marker close to the heading's own x.

14. **page_map.rs:1236-1242 | minor | Click cost grows as code letters × top-level nodes.** `in_code` calls `code_at` up to twice per letter, and each call scans the root's children. On a `height: auto` page of raw text in a very long note, one click outside the text could take seconds. **Fix:** cache the answer per node range.

## Not checked
- No tests were run. The red and green runs and the breaks are taken from the draft description. Its red messages are assertion failures or the helpers' own "no place" panics, not build errors.
- `commands.rs`, `lib.rs`, `packages.rs`, `page_pixels.rs` and `typst_engine.rs`, beyond the lookup calls, belong to the other reviewer.
- The time `kurbo` needs to stroke very long curves within the `MAX_STROKED` limit.
- Right-to-left text and rotated text in moves.
- Real glyph widths. The gap in finding 8 is an estimate, but well over the limit.

## Verdict
CHANGES
