<!-- report 1, 2026-12-27T14:29:13.824Z -->

## Findings

I traced these by reading; nothing was run. The spec's own severity rule is applied.

1. `src-tauri/src/page_map.rs:1934-1950` (`exact`) | **major** (regression of fix A2) | With `near`, the space that is swallowed at a soft wrap now competes with the first letter of the next line, and it wins.
   - **Cause:** Typst keeps that space as a glyph with zero advance at the end of the upper line (typst-layout `inline/shaping.rs:362-397`). It is therefore an `ending` letter for the offset after the space. The `retain` at 1937 only removes letters that stand before an added hyphen.
   - **Scenario:** `#set page(width: 120pt, margin: 10pt)\naaaaaaaaaa bbbbbbbbbb\n`. The caret is at 48, the end of the upper line, and Right moves it to 49. `caret(49, near = place of 48)` measures 0 pt to the zero-width space and about 55 pt to `b`.
     - Wrong: the end of the upper line, so the caret does not move.
     - Right: the left edge of `b` on the lower line, as at 87a3d5c.
   - **Effect:** This happens at every wrapped line. Right seems to do nothing, and the next Right lands after the first letter of the new line. A letter typed in between appears on the other line. D19 and the API pass the last caret place as `near`.
   - **Test gap:** `a_caret_around_a_wrapped_space_is_on_both_lines` (3693) and rules 1 and 2 of the sweep only ask with `near: None`.
   - **Fix:** When there is a starting letter, drop `ending` letters that are white space of zero width. Only a break with no space has two places. Add the case above with `near`, and a sweep rule that walks right and feeds the place back.

2. `src-tauri/src/page_map.rs:2591` (`nearest_end`) | **major** (regression of fix F, criterion 19) | A click below the text of an earlier page jumps to the end of the note when the later pages hold only code-made content.
   - **Cause:** "No later page has a line" was "all its lines are furniture". It is now `clickable(page).is_empty()`, meaning no direct text. Tables, equations and captioned figures are not direct text.
   - **Scenario:** `aaa\n#pagebreak()\n$ E = m c^2 $\n`, click on page 0 at (10, 600).
     - Wrong: 31, the end of the note, on page 1.
     - Right: 3, the end of `aaa`, as at 87a3d5c.
   - **Effect:** The same happens with a closing `#table(..)`, or with `#figure(.., caption: [..])` that did not fit and moved to the next page. That layout also leaves the large empty area a student clicks in.
   - **Fix:** When the clicked page has clickable lines, answer the end of the note only if every later page has no non-furniture line and no non-furniture picture. Keep the direct-text test for a page with no lines of its own. Test both an equation and a captioned figure on the last page.

3. `src-tauri/src/page_map.rs:1096` (`runs`), used at 2832-2836 | **major** (point E is only partly fixed, criterion 22) | A display equation that starts with a fraction, or with a sum with limits, splits the run. Down then skips the short line after it.
   - **Cause:** The threshold is `0.6 * size`, which is 6.6 pt. Fix list E and the code comment say "more than a row".
     - A display fraction is drawn numerator, denominator, then the rest (typst-layout `math/fraction.rs:70-71`). The rest goes up by about 0.686 em, or 7.5 pt, from the denominator.
     - Limits are drawn after their base (`math/scripts.rs:182-197`), so what follows a sum goes up even further.
   - **Scenario:** `$ a/b = c $\n\nDalej\n\n<a paragraph of full lines>`, Down from 5 (after `b`) with kept x = 400.
     - `b` is in run 0. `= c` and `Dalej` are in run 1.
     - `Dalej` is not under x and does not overlap `b`, so it is excluded.
     - Wrong: Down lands in the long paragraph.
     - Right: 18, the end of `Dalej`.
   - **Effect:** Coming down from a full line above at the same x, `= c` is missed as well. A short line or a heading after such an equation is ordinary in science notes.
   - **Test gap:** The sweep would report this ("misses line"), but its only display equation is `E = m c^2`.
   - **Fix:** Do not end a run on an upward jump between two lines of the same `Equation` node. Raising the threshold alone risks joining vertically centred table cells. Put a fraction-first equation followed by a short line into `LECTURE`.

4. `src-tauri/src/page_map.rs:684` and `1937-1940` | **minor** | A real end-of-line hyphen can be taken for a repeated one, and Up then gets stuck.
   - **Scenario:** The last body line of a page ends in an added hyphen, and the page has a footnote.
     - The next letter drawn is the footnote text, which starts earlier in the source, so the hyphen becomes `Generated`.
     - `retain` still removes the letter before it, because `added()` ignores the origin.
     - Up from the first line of the next page, with x at the right end, answers the break offset. The next Up resolves that offset on the next page again, so it repeats.
   - **Fix:** Skip letters inside footnote calls when looking for the next letter, and let `retain` count only an added letter whose run is still `Note`.

5. `src-tauri/src/page_map.rs:1603-1612`, `1631-1636` | **minor** | A click on a typed lone `-` can lose its letter.
   - **Cause:** `self.hyphen` is set for any single `-` text item, not only for one with an empty range.
   - **Scenario:** `#set page(footer: [Stopka])\n#table(columns: 2, [a], [-])\n`, click on the `-`. The footer is drawn next and starts earlier in the source, so `letter` becomes `None` and the click answers the end of the note instead of the cell's code.
   - **Fix:** Set `hyphen` only when `met.range.is_empty()`.

6. `src-tauri/src/page_map.rs:2309` (`column_left`) | **minor** | A blank line inside an indented block gets the page margin.
   - **Scenario:** `#block(inset: 1cm)[Tekst\n\nDalej]`. The caret on the blank line is 1 cm left of the block's text. At 87a3d5c it was at the text.
   - **Fix:** When the offset lies in the trailing block of a call, use the smallest left edge of the lines written in that same block.

7. `src-tauri/src/page_map.rs:2562-2569` (`last_end`) | **minor** | New quadratic work: for each clickable line, `position` searches all lines of the page by pointer.
   - **Scenario:** `#set page(height: auto)`, 300,000 short paragraphs, `#pagebreak()`, one more word, and a click below the first page. That is about 4.5 * 10^10 comparisons in one lookup.
   - **Fix:** Enumerate `lines` once, filter there, and take `runs[at]`.

**Fix list check**
- Point 0: the sweep can fail and tests real rules. Its gaps are the ones named in findings 1 to 3.
- B, C, G, H, I1 to I6 and J1 to J6 are fixed in the code as asked.
- D is fixed for the listed cases; finding 6 is a side effect.
- A1 is fixed except for finding 4. A2 introduced finding 1.
- E is incomplete (finding 3).
- F is fixed for a page without lines, but breaks a page with lines (finding 2).
- The `page_pixels.rs` and `typst_engine.rs` changes are correct.

## Not checked
- Test runs, the caret timings and the red runs: I have no way to execute. I read the tests and the code only.
- The exact fraction shifts of the bundled math font. I used 0.677 and 0.686 em from memory for New Computer Modern Math. The drawing order and the use of these constants are confirmed in the Typst source.

## Verdict
CHANGES


---

<!-- report 2, 2026-12-27T15:44:50.923Z -->

## Findings

As before, I traced these by reading; nothing was run.

1. `src-tauri/src/page_map.rs:2939-2946` (commit e339ec0) | **major** (regression, criterion 22) | In a two column note, Up and Down lose the kept x inside one column.
   - **Cause:** The kept x is reset whenever the two lines do not overlap horizontally and the note is `columned`. A short line and a centred equation in the same column do not overlap either. The code takes that for a change of column, which is also what its comment says.
   - **Scenario:** `#set page(columns: 2)\nWzor:\n\n$ E = m c^2 $\n\n<a paragraph of full lines>\n`, Down from 22 (before `W`), then Down again with the returned x.
     - The column is about 218 pt wide. `Wzor:` ends near x = 98 and the equation starts near x = 154.
     - The first Down goes to the equation through the same-run rule and returns x ≈ 154.
     - Wrong: the second Down lands about 83 pt into the first line of the paragraph.
     - Right: x stays 70.9 and the caret lands at the start of that line, as at 0c592b8.
   - **Effect:** The same happens with a centred title, on Up, and on the short line after an equation. The kept x drifts at each such step. "Wzór:" followed by an equation is ordinary in a two column lecture note.
   - **Test gap:** No sweep rule checks the kept x, and `COLUMNS` and `SHORT_COLUMN` have no centred line.
   - **Fix:** Reset x only when the step really changed column. Either let `line_beyond` say that it answered from its `other_column` branch, or also require that the two lines have different `runs`. Add the case above, and a sweep rule that the returned x stays the given one while the run stays the same.

2. `src-tauri/src/page_map.rs:2417-2430` (`blank_left`, point 10) | **minor** | In a block whose other lines are all short, the blank line after a centred equation starts at the equation again.
   - **Scenario:** `#text(size: 12pt)[Wzor:\n\n$ E = m c^2 $\n\nDalej]`, on the blank line after the equation. The filter keeps only lines of the block that overlap the equation, so only the equation remains.
     - Wrong: the left edge of the equation.
     - Right: the left edge of `Wzor:`. At 0c592b8 it was the margin, which is the same place here.
   - One full line in the block hides this. It is not the known case of a centred block.
   - **Fix:** Apply the overlap filter only when the note is `columned`.

3. `src-tauri/src/page_map.rs:3056` (`other_column`) | **minor** (already so before) | Down from a blank line at the foot of a column skips the next column.
   - **Scenario:** `#set page(columns: 2)\naaaa\n\n#colbreak()\ndddd\n`, Down from 27, the blank line. The caret has no line of its own, so `current` is `None` and the next column is never looked for.
     - Wrong: the end of the note.
     - Right: `dddd`.
   - Up and Down never stop on that line. Only Left, Right or typing brings the caret there.
   - **Fix:** Fall back to the line already chosen for `run`.

4. `src-tauri/src/page_map.rs:2209-2211` (point 5) | **minor** | A note that starts with a page break puts the blank line between two breaks on page 0.
   - **Scenario:** `#pagebreak()\n\n#pagebreak()\nb\n` at 13. `next` is cleared and there is no `prev`, so the answer is `top_left(0, ..)`.
     - Wrong: page 0.
     - Right: page 1.
   - **Fix:** With no `prev`, use page 0 plus the number of breaks before the offset, held to the last page.

**Fix list check**

| Point | Result |
|---|---|
| 0 | Done. The new rules can fail and cover the round 3 findings. They do not check the kept x (finding 1). |
| 1 | Fixed. With `near` fed back, Right goes to the first letter of the lower line, and Left goes back through the space to the upper line. A break with no space keeps its two places. |
| 2 | Fixed for equations, tables, figures and images on later pages. The end of the note stays the answer when nothing is drawn later. |
| 3 | Fixed. The parts of one equation are one run, also for a matrix or `cases`, and cells of a table stay apart. |
| 4 | Fixed in both directions. |
| 5 | Fixed, except for finding 4. |
| 6, 7, 8, 9 | Fixed. |
| 10 | Fixed for an indented block, with the side effect in finding 2. |
| 11 to 15 | Fixed. The work is counted or done once, as asked. |

**Docs:** The amended Commands table, the text on `near`, the error names, the two reasons for a page not drawn and the 3% limit all match the code.

## Not checked
- Test runs and caret timings: I cannot execute anything.
- The exact x values in finding 1. They are estimates from the default margin, the 4% gutter and the letter widths. The finding only needs the two lines not to overlap.

## Verdict
CHANGES

Finding 1 is the only one that blocks. It is a small, local change to one condition.
