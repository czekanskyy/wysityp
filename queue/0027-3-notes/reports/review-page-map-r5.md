<!-- report 1, 2026-12-27T17:33:22.478Z -->

## Findings

All code references are to `<main checkout>/.claude/worktrees/review-0027-3-r5/src-tauri/src/page_map.rs`. I traced these by reading; nothing was run.

**1. `page_map.rs:1323` (`part`, used at 1404 and by the click at 1632) | major (criterion 17) | A show rule on text makes every later click in that sentence answer the wrong offset, and typing goes there.**

- **Source:** `#show "Typst": strong\nKurs Typst na wydziale\n`. The sentence is one text node, bytes 22..44.
- **Click:** on the left half of the `w` of `wydziale`. Answer: 26, the space after `Kurs`. Right: 36.
- **Also wrong:** a click on the `T` of `Typst` gives 22, right is 27. The caret for 36 to 44 has no letter of its own and lands at the end of the line.
- **Why it matters:** with `near` set to the click, `exact(26)` finds the wrong `w`. The caret is drawn where the student clicked while the letter typed goes into `Kurs`.
- **Who meets it:** any note with a text rule. That includes `#show regex(" [aiouwz] "): …`, a common way to keep one-letter Polish words off line ends.
- **Cause:** Typst cuts the text node around the match and each piece keeps the node's span, with offsets starting again at 0. `typst-realize-0.15.1/src/lib.rs:1487` (`slice_textual`) says so in a comment. `part` adds `within` to `node.start` without checking that the source holds that text there; only a hyphen is checked (line 1333).
- **Why it is not a known limit:** the listed one is recased text "off by a letter". Here the error is the length of everything before the piece.
- **Why tests miss it:** `replaced_or_recased_text_answers_every_lookup_without_a_panic` (4989) checks only for panics and character boundaries. Sweep rule 5 (5211) compares the place of the answer near the click, not the offset, so this bug would pass it.
- **Fix:**
  - When a piece does not match the source at `node.start + within`, or starts before what the node already drew, look for its text from the last matched end inside the node.
  - If it is not found, treat the letter as made by code, with no offset inside the text.
  - Let the click use the same mapping.
  - Add a text rule to the fragments, and make rule 5 compare offsets where a letter starts.

**2. `page_map.rs:2338` (`side_of_letter`), used at 2423 to 2431 | major (criterion 18, empty line) | A blank line after a table or an outline is placed inside it.** The line is counted from the baseline of the last letter in the source, not from the bottom of what the call drew.

- **Table, no text after it:** `#table(columns: 2, [raz \ dwa \ trzy], [b])\n\n`, offset 44.
  - The last letter in the source is `b`, in the first row line, at about 83 pt.
  - The caret goes one line below it, at about 97.5, on the line `dwa` inside the table. Right is below the table, at about 131.
  - This is where a student stands after pressing Enter to go on.
- **Table, with `Dalej` after the blank line:** the caret is halfway between `b` and `Dalej`, at about 110, over `trzy`.
- **Outline:** `#outline()\n\n= Jeden\n\n= Dwa\n\n= Trzy\n`, offset 11.
  - The title of the outline carries the span of the call (`typst-library-0.15.1/src/model/outline.rs:260`), so it is the previous neighbour.
  - The caret is halfway between the title and the heading `Jeden`, over the entries.
- **Same cause:** a figure with its caption on top, and a block quote with an attribution.
- **Why tests miss it:** the only uneven table of the matrix (5534) has its tallest cell last, there is no outline in a swept note, and no rule compares a blank line with what is drawn above it.
- **Fix:**
  - Count from the lowest line or picture on that page that the outermost call holding the previous neighbour drew. For an outline this includes the entries, whose letters have the spans of the headings.
  - Add a table with a short last cell and an outline to the fragments.
  - Add a rule that a blank line overlaps no drawn line.

**3. `page_map.rs:3105` (`other_column`) | minor | Down goes up inside the last row of a table, also in a note without columns.**

- **Source:** `#table(columns: 2, [raz \ dwa \ trzy], [b])\n`.
- **Move:** Down from `trzy` (offset 35) answers 40, before `b`, two lines higher. Right is the end of the note, or the next page.
- **Reverse:** Up from `b` goes down to `trzy` when nothing is above the table.
- **Cause:** the two cells do not overlap and are different runs, so the second counts as the next column.
- **Fix:** ask for another column only when `self.syntax().columned`, and never take a line against the direction of the step inside one table row.

**4. `page_map.rs:3078` and 2981 | minor (criterion 22) | In a note with columns the kept x is lost after a table with uneven cells.**

- **Source:** `#set page(columns: 2)\n#table(columns: 2, [raz \ dwa \ trzy], [b])\n\nDalej\n\n<full lines>`.
- **Move:** Down from `trzy` with kept x 110 goes to `Dalej`, which is in the run that `b` started. `crossed` is true, so the returned x is the end of `Dalej`, though the column did not change.
- **Cause:** a different run is taken for a different column.
- **Fix:** for a line found through `under`, also require that it does not overlap the current line.

**5. `page_map.rs:3000` (`higher`) | minor | Down on the last line stays when the note ends in larger text.**

- **Source:** `maly #text(20pt)[Duzy]`, with no newline at the end.
- **Move:** Down from offset 1 stays at 1. Right is the end of the note.
- **Cause:** the check compares the tops of the carets. The top beside 20 pt text is about 8 pt higher on the same line.
- **Fix:** compare baselines.

**6. `page_map.rs:2519` (`top_left`) | minor | The empty page ignores the margin of the note.**

- **Source:** `#set page(margin: 2cm)\n\n`, at its end.
- **Wrong:** the caret is at 70.87, 70.87. Right is 56.69, 56.69, and the first letter typed makes it jump. A blank line after a closing `#pagebreak()` has the same fault.
- **With a header or footer:** the left margin is also used as the top one, so `margin: (x: 2cm, y: 3cm), numbering: "1"` is 1 cm too high.
- **Fix:** read the `margin` of the page rule where it is a plain length, or use the edges of another page's body.

**7. `page_map.rs:1032` | minor | `#show: columns.with(2)` is not seen as columns.**

- **Cause:** the callee is a field access, so its `leaf_text` is empty and `columned` stays false.
- **Effect:** with text that fills both columns, a blank line in the second one gets the left edge of the first (`column_left`, 2485).
- **Why it is not covered:** the description says a source with `columns` is recognised.
- **Fix:** go down to the first identifier of the callee, as `trailing_blocks` does (215).

## Not checked

- No test, matrix or compile was run. The pt values of findings 2 and 5 are computed from Typst's default spacing.
- The security, cost and panic pass, and the engine, commands and pixel files, as the brief left them to others.
- Criteria 34 and 44, whose proof lies in `typst_engine.rs` and `commands.rs`.
- The commit order of the red and green runs: I had the description, not the commit list.
- Right-to-left text and vendored template packages.

## Verdict

CHANGES
