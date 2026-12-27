<!-- report 1, 2026-12-27T14:28:19.701Z -->

## Findings

All times below are estimates for a release build at about 4 GHz. I could not run anything.

**1. `src-tauri/src/page_map.rs:1913-1945` (`exact`) | major | With `near`, the characters of the whole source range are counted once for every occurrence, instead of once.**

- **Lines:** `within` runs `chars(range.start..offset)` and `chars(range)` (1917-1923). The new chain maps it over all of `inside` (`.chain(inside.into_iter().map(within))`, 1944). At 87a3d5c, `choose(&inside, near)` picked one spot first, and only that one was counted.
- **Scenario:**
  - The note is `#let f(b) = for i in range(9) { b; parbreak() }`, then `#f[#{ "a " * 32000 /* 900 KB of comment */ }]`, on a narrow page with `height: auto`.
  - The displayed string takes the span of the code block. That is not a text node, so each letter's range is the full 900 KB.
  - Each wrapped line is its own text item, so about 260,000 letters fit the walk budget (about 4 units each).
  - With the caret in the middle of the comment, all of them are `inside`, and each one reads about 1.35 MB. The total is about 3.5e11 bytes, or roughly 2 to 4 minutes at 1.5 to 3 GB/s.
  - The compile itself should take seconds.
- **Reach:**
  - `derived` calls `exact` even when the offset is code (2357-2358).
  - `typeset` calls `caret(offset, request.near)` while it holds `gate` (`typst_engine.rs:600`, `670`). Each keystroke there also blocks every later compile, preview and export.
  - `page_caret` and `page_move` reach it too.
- **Fix:** Work out the part once per distinct range, for example by remembering the last `(range, part)`. Alternatively, pick the nearest inside spot by its box and count only for that one. Add a test with a counter.

**2. `src-tauri/src/page_map.rs:2002-2016` (`between`) | major | The table of text sizes is searched linearly for each letter, so the cost is letters times distinct sizes.**

- **Lines:** `sizes.iter_mut().find(|(size, _)| *size == run.size)` runs for every direct body letter. Nothing bounds `sizes`.
- **Scenario:**
  - `#let f(b) = for p in range(3500) { for i in range(100) { text(size: 1pt + (p * 100 + i) * 0.00001pt, b) }; parbreak() }`, then `#f[a]`, then ordinary text in the last size, then a blank line.
  - The `a` sits in a trailing block, so it counts as direct text.
  - 350,000 distinct sizes cost 2 budget units each. The remaining 350,000 or so letters each scan the whole table.
  - That is about 1.8e11 comparisons, or roughly 45 to 90 seconds for one caret on a blank line.
  - Down on the last line calls `derived` twice (2687 and 2782), so it takes about 1.5 to 3 minutes.
  - Typing on that blank line pays the single cost on every typeset, again under `gate`.
- **Fix:** Count in a `HashMap<u32, usize>` keyed by `size.to_bits()`. The body size does not depend on the offset, so it could also be computed once per `Shown`.

**3. `src-tauri/src/page_map.rs:981-988` (`Syntax::place`) | minor, borderline | Every `columns:` argument scans all children of its grandparent, whatever that node is.**

- **Lines:** `rule.children().any(|child| child.leaf_text() == "page")`, where `rule` is `node.parent().parent()`. It is not limited to a set rule or a call.
- **Scenario:**
  - `#let x = ((columns:0),(columns:0),…)` in 1 MB holds about 83,000 dictionaries in one array of about 167,000 children.
  - That is about 1.4e10 child visits, each with an `Rc` clone and drop, or roughly 40 to 90 seconds.
  - It is paid once per compiled revision, at the first lookup, so on every typeset that sends a caret. The compile should take under a second.
- **Fix:** Check that the grandparent is a `SetRule` or `FuncCall`. Then look only at its callee or target, and skip the check once `columned` is true.

**4. `src-tauri/src/page_map.rs:2562-2569` (`last_end`) | minor | The index of each clickable line is found by a linear `position`, which is quadratic in the lines of a page.**

- **Scenario:** A page with `height: auto` has about 260,000 to 350,000 one-letter lines from a repeated `#f[a a a …]`, followed by `#pagebreak()` and `b`. A click in the bottom margin of page 1 does 3e10 to 6e10 pointer comparisons, roughly 10 to 20 seconds per click.
- **Fix:** Enumerate `self.lines(page)` and filter in place, so the index is already known.

**5. `src-tauri/src/page_map.rs:2913-2921` and `2968` (`rects`) | minor | The work limit counts letters only, but `page_rects` also scans every picture for each range.**

- **Scenario:** A page holds about 250,000 repeated images and almost no letters, so `ranges * letters` is near 0 and passes. A page that sends 4096 ranges matching nothing causes about 1e9 visits over 30 MB of `Picture`, roughly 5 to 10 seconds. `MAX_RECTS` does not help, because no rectangle is made.
- **Fix:** Add `sheet.pictures.len()` to the sum.

## State of the fix list

| Point | State |
|---|---|
| H | Closed. `told` uses a checked `get` and rejects saturated values in both the collector and the probe. I found no other slice of a glyph range. |
| I1 | Closed. Ranges are merged and searched with `partition_point`. |
| I2 | Closed. Line ends are computed once per source line. The marks looked at are charged to the walk budget, at most 2^20 in total. |
| I3 | Closed. Only runs of text nodes are split, and only up to 16 characters and 64 bytes. |
| I4 | Closed. White space is noted on the node. |
| I5 | Closed. Fills and strokes are both charged, at most 2^20 segments per click. |
| I6 | Closed for letters (2^26). Pictures are not counted, see finding 5. |
| J4 | Closed for clicks. A cut page, or a cut later page that could change the answer, gives none. |
| J6 | Closed. All five lookups go through `on_shown`. No lock is held while the answer is made, and `gate`, `pictures` and `shown` are taken in an order that cannot deadlock. |

- **Other bounds that hold:**
  - Kept shapes are one per span and page, and their segments are charged.
  - `runs` is n log n.
  - Footnote and break lookups are binary searches.
  - Blank line counting is one pass over the source, with no overflow under 1 MB.
  - The kept `part` in `page_pixels.rs` is always a valid index of `TRIES`.
- **Truncated walk, carets:** A caret past the budget still gets a place from the last letter that was walked. That is unchanged from before and has no security effect.
- **Access control and package gate:** This diff does not touch path checks or `packages.rs`.

## Not checked

- No timing was measured. The operation counts follow from the code. The seconds are estimates, and the budget units per letter or image (2 to 4) are my reading of Typst's frames.
- I did not compile the hostile notes, so their compile times are also estimates.
- I did not review whether caret places are right (points A to G, J1 to J3) beyond their bounds and panics.

## Verdict

CHANGES


---

<!-- report 2, 2026-12-27T15:44:29.342Z -->

## Findings

All times below are estimates for a release build at about 4 GHz. I could not run anything.

**1. `src-tauri/src/page_map.rs:2035-2041` (`exact`) | major | The new white space check trims the whole source range of every ending letter. A run of spaces is one node, so its full length is read once per occurrence.**

- **Lines:** `ending.retain(|&spot| { let range = …range(); !text.get(range).is_some_and(|part| part.trim().is_empty()) })`. A `Space` node is not a text node, so its letter carries the range of the whole node. `trim` has to read all of it, because it holds nothing but spaces.
- **Scenario:**
  - The note is `#let f(b) = for p in range(5000) { for i in range(100) { b }; parbreak() }`, then `#f[<900 KB of spaces>b]`.
  - Typst's lexer makes one `Space` node of the 900 KB. It is drawn as a single space with that node's span.
  - Each repetition costs about 2 budget units (space and `b`), so about 500,000 space letters fit the walk.
  - With the caret right before `b` and any `near`, `starting` is not empty and all 500,000 space letters are in `ending`.
  - That is about 4.5e11 characters. At 0.5 to 1 ns each it takes roughly 4 to 7 minutes.
  - The compile should take seconds, since its paragraphs are short and it reads the spaces once.
- **Reach:** `typeset` calls `caret(offset, near)` while it holds `gate`, so each typeset with the caret there blocks every later compile, preview and export. `page_caret` and `page_move` reach it too.
- **Origin:** This is new in this diff (253516e). It is the same cost that point I4 of round 2 removed from `make_lines`.
- **Fix:** Use the rule that `make_lines` already has (780-789): `run.gap || run.text && …trim()…`. A gap is then answered from the flag, and a text letter covers only its own glyph. Moving that closure into one helper on `Sheet` keeps the two from drifting apart.

## Points 11 to 15

| Point | State | Worst case now |
|---|---|---|
| 11 | Closed for `inside` letters. One count per distinct range, kept in a map. | One pass of at most 1.8 MB per distinct range, plus one hash per letter. Distinct ranges around one offset are nested nodes, so even 2,000 levels stay at 1 to 3 seconds. |
| 12 | Closed. `body_size` uses a map keyed by `to_bits()` and runs once per shown document. | About 10^6 hash operations, well under 0.1 s, once. |
| 13 | Closed. Only a `SetRule` or `FuncCall` is looked at, only its target, and not once `columned` is true. | One scan of a set rule's children for each `columns:` directly in its arguments. An array of dictionaries costs O(1) each. |
| 14 | Closed. Lines are enumerated once. | Linear in the letters, plus the sort in `runs`. |
| 15 | Closed. Letters and pictures both count towards 2^26. | At most 6.7e7 visits, under a second. |

## The other additions

- **`block_around`:** One walk down the tree, at most the children along one path. It always moves to a strict child, so it ends. It runs once per blank line lookup.
- **`blank_left` and the `own` search in `column_left`:** Each is one pass over the page's letters, plus a binary search per line. `own` is found once, not per line.
- **`equation_at`:** The index is guarded by `checked_sub`, so an empty list or an offset before the first equation gives none.
- **`runs`:** n log n, with a few binary searches per pair of lines. `reached` is guarded against 0.
- **`nearest_end`:** Linear over the later pages. `sheets()[page]` is in range, because there is one sheet per page. A cut later page still gives no answer.
- **`body` cell:** No deadlock. Its initialiser reads only `sheets` and `syntax`, which never read `body`. The `RefCell` in `exact` is not borrowed again inside its own closure.
- **`Probe` hyphen range and `between`:** I found no new slice that can panic.
- **Access control and package gate:** The diff changes only `page_map.rs` and the spec text, so neither is touched.

## Not checked

- No timing was measured, and I did not compile the hostile note.
- I did not review whether the caret places of points 1 to 10 are right, beyond cost, bounds and panics.

## Verdict

CHANGES

Finding 1 is the only thing in the way, and the fix is one condition.


---

<!-- report 3, 2026-12-27T17:30:37.372Z -->

## Findings

All times are estimates for a release build at about 4 GHz. I could not run anything.

**1. `src-tauri/src/page_map.rs:868-881`, called at `1513` (`OpenList::new`) | major | Each start tag of a list copies the spans of all its items, but costs one budget unit.**

- **This is not from the last diff.** It was already there in round 3 and I missed it. Your question about work times something the note chooses is what brought it up.
- **Lines:** `list.children.iter().map(|item| item.span()).collect()` runs for every `Tag::Start` of a `list` or `enum`.
- **Scenario:**
  - The note is `#show list: none`, then `#let x = box(width: 0.1pt, list(..range(250000).map(i => [a])))`, then `#repeat(box(width: 0.2pt, repeat(x)))` on a page wide enough.
  - A show rule that returns nothing keeps the list's start and end tags in the frame.
  - `repeat` lays its body out once and pushes up to 1000 clones of the same frame. Two nested ones therefore unfold to as many as a million at almost no compile cost.
  - At about 3 to 6 units each, the walk meets 175,000 to 350,000 list tags before the budget ends.
  - Each tag reads 8 MB of items and fills a new 2 MB `Vec`, about 1 ms. The total is roughly 3 to 6 minutes, and about four times that with a million items.
- **Reach:** It is in `sheets()`, so the first lookup of every revision pays it. `typeset` does that lookup while holding `gate`, so each keystroke blocks later compiles, previews and exports.
- **Fix:** Keep a clone of the `Content` (a reference count) and an index of the next item, and read one span when a body tag asks for it. That is constant work per tag.

**2. `src-tauri/src/page_map.rs:3101-3115` (`same` in `line_beyond`) | minor, borderline | The line's index is found by a pointer `position` inside a filter, so the cost is quadratic in the lines of a page.**

- **When it runs:** Only when no line lies in the direction of the step, and only for lines that do not overlap the current one. It then runs in both passes of `column`.
- **Scenario:** A tall page has a narrow left column of one-letter lines. The current line stands far to the right at the bottom, and one more line is drawn after it higher up. Down then compares about L² pointers.
- **Numbers:** 350,000 lines give 1.2e11 comparisons, about 30 to 40 seconds. The ceiling the budget allows is about 524,000 lines, or 70 to 90 seconds.
- **Why minor:** `page_move` does not hold `gate` and runs off the window thread, and it is paid once per key press.
- **Fix:** Let `column` enumerate the lines and pass the index to `next`. This is the same change as in `last_end`.

## Your questions

| Item | Worst case |
|---|---|
| White space in `exact` | Closed. `Sheet::blank` answers a gap from its flag. A text letter covers only its own glyph, so the cost is a few bytes per letter. `make_lines` uses the same helper. |
| `pages_between` | Four binary searches. |
| Blank line count in `between` | One pass over the source, about 1 to 2 ms for 1 MB, once per lookup. |
| Letters check in `nearest_end` | Stops at the first letter outside furniture. At most about 10^6 letters and pictures over all later pages, a few ms. |
| `derived` after Down | One more linear lookup, as before this diff. It now only also compares the place. |

- **`pages - 1`:** Safe. Typst always lays out at least one page, because it adds an empty one when nothing else is there.
- **`pages_between` subtraction:** Safe. Column breaks are a subset of `breaks` over the same bounds, and a reversed range gives 0 minus 0.
- **Other indexes:** `runs[at]`, `lines[at]` and `sheets()[page]` all stay in range.
- **Deadlock:** None. The diff adds no lock and no new cell outside tests.
- **Access control and package gate:** Not touched by this diff.

## The whole of the lookups

I looked for every place where work is letters, tags or lines times something the note chooses. Only the two findings above remain. The rest is bounded as follows:

- **Walk:** Glyphs and frame items are charged. Shapes are measured once per span and page. Node, footnote, furniture and code lookups are binary searches.
- **Lines:** Each letter looks back over at most 64 lines.
- **`exact` and `between`:** One count per distinct range, one text size table per document, and at most two pictures asked for their call.
- **Click:** At most 2^20 curve segments in all, and 10,000 for one stroke. For cubic strokes I would guess seconds to a few tens of seconds.
- **Selection:** At most 2^26 ranges times letters and pictures.
- **`last_end`, `runs`, `column_left`, `blank_left`:** Linear, or n log n.

## Not checked

- I did not compile the hostile notes. That the tags survive inside the repeated box is my reading of Typst's source, so a quick test of finding 1 is worth doing first.
- I did not review whether the caret places and moves are right, beyond cost, bounds and panics.

## Verdict

CHANGES

Finding 1 is the only blocker. Finding 2 is a small change worth making at the same time.
