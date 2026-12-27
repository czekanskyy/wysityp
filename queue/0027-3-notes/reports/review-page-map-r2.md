<!-- report 1, 2026-12-27T03:10:20.437Z -->

## Findings

All paths are in `<main checkout>/.claude/worktrees/review-0027-3-r2`. I traced everything by reading; I ran nothing.

**1. `src-tauri/src/page_map.rs:1961-1966`, `1048-1115`, `2056-2059` | major | Home, a click in the left margin, and Up/Down at the left margin give the end of the line when Typst repeats a hyphen at the line start**
- **Failure:**
  - The note has `#set text(lang: "pl")` and a paragraph of three or more lines. `biało-czerwony` breaks after its own hyphen onto a middle line.
  - For Polish, Typst repeats the hyphen at the start of that line (typst-layout `inline/line.rs:158-167`, `should_repeat_hyphen`). It passes `trim.shaping` of that same line as the position, so the glyph resolves to E, the first byte of the following line.
  - `part` turns it into the empty range E..E, so `added()` is true. It is also the leftmost letter, so `ends` returns `range.end`, which is E.
  - Home on `czerwony …` gives E, but the caret is drawn before `czerwony`. The next typed letter lands one line further on. The right answer is the offset of `c`.
  - `stops` has the same hyphen first at that x, so Up/Down at the margin also give E. `nearest_end` does the same for a click left of the line.
- **Fix:** Tell a start hyphen from an end hyphen: an added hyphen with note letters after it on its line is a start hyphen. Give it no stop, no end and no `exact` match, or map it to the start of the next letter. Add a test with a Polish compound word over three lines.

**2. `page_map.rs:1563-1583`, `1513-1527` | major | Up gets stuck on a source place that is drawn twice**
- **Cause:** `exact` always prefers a letter that starts at the offset over one that ends there, even when `near` points at the latter. `choose` measures to the centre of the letter, not to the edge where the caret stands.
- **Failure (a), a line that breaks with no space:**
  - This happens after a typed hyphen (`biało-` / `czerwony`), after `/`, or inside a long URL. N is the break.
  - Up from the line below, with x at the right edge, gives N drawn at the end of the upper line. The next Up asks `exact(N, near = that end)`, which answers `c` on the lower line. Up then returns to N, and so on without end.
  - End followed by Up does nothing, End followed by Home goes to the wrong line, and End followed by Down skips a line.
- **Failure (b), several lines from one source node:**
  - This happens with `#bibliography(..)` or `#lorem(40)`. In a bibliography, Up at the left margin reaches a wide continuation line whose centre is about 200 pt away.
  - The short `[k]` of the line below is nearer by centre, so the next Up starts from there and comes back to the same line.
- **Fix:** With `near` set, collect the starting and ending letters together. Compare the distance from `near` to the caret place each would give (left edge, right edge, or share). Without `near`, keep today's order.

**3. `page_map.rs:1646-1668`, `1696-1718` | major | The caret after a footnote that ends a line is at the bottom of the page**
- **Failure:** The note is `Zdanie.#footnote[Źródło.]\n\nDalej`.
  - *Right after `]`:* no letter touches the offset, because the marker "1" has a detached span and so counts as `Generated`. `between` takes the last `.` inside the footnote as `prev`, and the caret is drawn in the footnote text. It belongs after the marker in the text line.
  - *Blank line below:* it gets the same `prev`. `Dalej` lies above the footnote, so `below` is dropped and the caret goes one line under the footnote. It belongs between the two paragraphs.
  - *End, then Down:* this starts from the footnote line and leaves the page or jumps to the end of the note.
- **Fix:** Skip letters written inside a `footnote` call as neighbours when the offset is outside that call. Then `after_written` finds the marker through `line.right`.

**4. `page_map.rs:1743-1794`, `1765-1770` | major | The caret after an image on its own line is drawn over the image or in the paragraph before it**
- **Failure:** The note is `Tekst\n\n#image("a.png")\n\n`.
  - *At the end:* `prev` is the `t` of `Tekst`, and only blank source lines are counted. The caret is 3 × 14.4 = 43 pt under `Tekst`, inside any picture taller than about 30 pt. If the image moved to the next page, the caret stays on the old one.
  - *Right after `)`:* the caret is at the end of `Tekst` (line 1768).
  - *With only an image in the note:* the caret is at the top left, over the image.
  - Fix point B2 of round 1 was done only for images inside a text line.
- **Fix:** `Sheet::pictures` already holds `start` and the bounds. Use a picture whose `start` lies between `prev` and the offset as the lower neighbour. Right after the call, use its right edge.

**5. `page_map.rs:1785`, `1606-1609` | major | The caret on a blank line after a display equation is in the middle of the page**
- **Failure:** The note is `Wzór:\n\n$ E = m c^2 $\n\nDalej`, at the blank line after the equation. `prev` is the last math letter, so `line_left(prev)` is the left edge of the centred equation, roughly 270 pt. The right x is the margin, 70.87. The same happens after a figure caption and after `#align(center)[..]`. The heavy fixture has one such equation per section.
- **Fix:** Take x from `next` when it is direct text in the same column. Otherwise use the left edge of the column or page, never the left edge of a line in code or a centred line.

**6. `page_map.rs:2006-2011` | major | A click on a page with no line of direct text answers nothing**
- **Failure:** With `aaa\n#pagebreak()\n`, a click on the blank second page gives `None`. With `#set text(lang: "pl")\n`, a click anywhere gives `None`, so the caret stays where it was, possibly before the rules. Criterion 19 asks for the end of the note below the last line. The test at 3362 fixes the `None` for a page with only a drawing.
- **Fix:** When no later page has a body line, answer `text().len()`. Otherwise answer the end of the nearest earlier line.

**7. `page_map.rs:488-492` | minor | A page break between a `#let` and its use splits a drawn line**
- **Failure:** The note has `#let uwaga(b) = [Uwaga: #b]`, then a later `pagebreak` call (also one inside a `#show heading` rule), then `#uwaga[tresc]`. `broken_between` compares the offset in the `#let` body with that of `tresc`, so `Uwaga:` becomes a line of its own with no direct text. Up from the line below at the left margin then lands inside the `#let`, against rule A5.
- **Fix:** Test for a break only between letters whose runs are `placed`.

**8. `page_map.rs:1238-1264`, `1909-1917` | minor | A click on the right half of a heading number goes to the end of the heading**
- **Failure:** With `#set heading(numbering: "1.")\n= Abc`, the number glyphs carry the span of the whole Heading node. The right half of `1` or `.` gives the offset after `c`, and the left half gives the offset of `=`. A list marker gives the start of the text.
- **Fix:** In `Probe::met`, return `None` when `node.marker` is set, so that `nearest_end` answers.

**9. `page_map.rs:2023`, `682` | minor | A click below the text can land on an empty list item higher up**
- **Failure:** With `a\n\n- \n\nb\n#pagebreak()\nc`, clicking low on page 1 gives the empty item instead of the end of `b`. The letters of empty items are pushed last, so their line has the largest `first`.
- **Fix:** Choose by baseline within the last column, or give empty items the index at which their tag was met.

## Round 1 fixes checked in the code

- **Done:** A1, A2, A4, A6, A7, A8, A9, A10, B1 except footnotes, B3, C1 to C3, and the offset shift of D in this file.
- **Partly done:**
  - A3: the repeated start hyphen is missing (finding 1).
  - A5: finding 7.
  - B2: block images are missing (finding 4).

## Criteria

- **Met in this file:** 17, 20 (apart from finding 8) and 25.
- **Not met:** 18 (findings 3, 4, 5), 19 (finding 6) and 22 (findings 1, 2).

I found no reachable panic, bad slice or quadratic scan in ordinary notes.

## Not checked

- Criteria 16, 34, 35, 44 and 53: their proof is outside this file or needs a measurement.
- The test runs and the red-to-green record: I have no shell, so I only read the tests.
- The exact line breaks in findings 1 and 2: I derived them from the Typst sources, not from a compiled note.
- Right-to-left and rotated text: only the transforms were read.

## Verdict

CHANGES
