<!-- report 1, 2026-12-27T03:09:20.253Z -->

## Findings

1. `src-tauri/src/page_map.rs:893-899`, called for every run at `:1087-1088` | **major** | `placed` and `in_furniture` scan every `#let`, `#set` and `#show` range (and every `header:`-like argument) for each run. C3 fixed `in_code` this way but not these two.
   - **Scenario:** about 110,000 `#let a;` (7 bytes each, 770 KB, cheap to evaluate). After them comes a `repeat` inside a box inside a `repeat`, whose body alternates spans. Typst shares those frames, so the compile stays small.
     - The walk then meets up to about 10^6 runs, each scanning 110,000 ranges: about 10^11 steps, a minute or more.
     - `typeset` runs this at `typst_engine.rs:660` with the gate held (`:590`), and again for each new revision. Every later typeset, `render_note`, `render_math` and PDF export waits behind it.
     - The walk covers all pages, so the content need not be in view.
   - **Fix:** merge the ranges into sorted, disjoint ones once in `Syntax::new`. `index` already pushes them in source order. Then use `partition_point`, as `in_code` does.

2. `src-tauri/src/page_map.rs:597-627` and `:1457-1477` | **major** | Empty items are still quadratic, so C3 is not closed. There are two causes:
   - `marker` copies every generated letter within 0.6 × 11 pt of the baseline into a new `Vec`, once per empty body, and sorts it for headings. The baseline index does not help when all of them are on one line.
   - `source_line(text, start)` reads the whole source line once per drawn body.
   - **Scenario A:** one `[- ]` in a nested `repeat` gives about 10^5 empty bodies on one baseline, within `MAX_WALKED`. That is 10^5 × 10^5 copies of 24 bytes, tens of seconds to minutes.
   - **Scenario B:** the same item inside a single 900 KB source line. That is 10^5 × 900 KB of byte steps, also tens of seconds.
   - Both run under the gate, as in finding 1.
   - **Fix:**
     - Compute the line end once per entry of `empty_items` and `empty_headings`.
     - Stream over the marks without a `Vec`.
     - Cache the marker by place and baseline, or charge the marks looked at to a budget.

3. `src-tauri/src/page_map.rs:2060-2070` (`stops`) | **major** | The ligature rule splits any letter whose source range is all alphabetic. For text drawn from `#name`, that range is the whole identifier, not a glyph cluster. Each occurrence pushes one 32-byte `Stop` for each character of the name.
   - **Scenario:** `#let aaaa… = "x"` with a 450,000 letter name, then `#set text(1pt)` and `#for _ in range(600)[#aaaa… ]`. The note is about 900 KB and trivial to compile.
     - The line has no direct text, so `chosen` returns every occurrence.
     - One `page_move` up or down onto it asks for 600 × 450,000 × 32 B, about 8.6 GB, plus the copy when the `Vec` grows.
     - A failed allocation ends the process, and unsaved text is lost.
   - **Fix:** split only letters whose node is `text`, and only up to a small number of characters (16, say). The cap is needed too, because a long cluster of alphabetic combining marks reaches the same path.

4. `src-tauri/src/page_map.rs:786-806` (`index`) | **major, margin not measured** | `index` recurses once per level of the syntax tree. Typst's `MAX_DEPTH` of 256 does not bound that depth: the loop in `code_expr_prec` (typst-syntax `parser.rs:626-679`) wraps left-associative operators and call chains without raising it.
   - **Scenario:** `#if false { 1+1+1+… }` with several thousand terms, 10 to 20 KB.
     - The branch is never evaluated, so the compiler only numbers and drops the tree, with small frames.
     - `index` then recurses to the same depth on a blocking thread (no stack size is set anywhere in the crate). Its frame holds `LinkedNode`s, `Rc` iterators and the inlined `place` and `empty`, so it should overflow first.
     - A stack overflow aborts the process; `catch_unwind` cannot stop it.
   - I could not run code, so I have not shown at which depth the compiler's own `numberize` overflows. Check with a test at depths from 2,000 to 20,000 on a 2 MB thread.
   - **Fix:** walk with an explicit stack of node and offset. `index` does not need `LinkedNode` parents.

5. `src-tauri/src/page_map.rs:695-701` | minor | `space` trims the letter's whole source range. A space glyph's range is its whole `Space` node.
   - **Scenario:** 500 KB of spaces between two letters, drawn 10^5 times by nested `repeat`. `make_lines` reads 5 × 10^10 bytes, about a minute, at the first lookup that needs that page's lines.
   - **Fix:** store "is a space" on the node in `index`, or cache the answer per run.

6. `src-tauri/src/page_map.rs:2387-2395` and `:2401-2423` | minor | `MAX_SEGMENTS` guards only the stroke. `curve.contains` for a fill has no limit and builds a new path each time. The stroke limit is per item, so up to 2^20 items may each cost 10,000 segments.
   - **Scenario:** a filled curve of 100,000 segments, repeated 10^5 times. One click costs 10^10 segment steps and holds a blocking thread at full load; each further click adds a thread. No lock is held. It is minor because the draw guard already pays the same order in `shape.bbox`.
   - **Fix:** charge the segments of each tested curve to `Probe::left`, for fills and strokes.

7. `src-tauri/src/page_map.rs:2308-2352` | minor | `page_rects` bounds ranges and rectangles, but not the work. Each range visits every letter of up to 32 pages.
   - **Scenario:** 4096 ranges over a page with 10^6 letters on a few lines. That is 4 × 10^9 letter checks with few rectangles, so `MAX_RECTS` never stops it. It takes ten seconds or more, a minute when the ranges cover everything.
   - **Fix:** visit the letters once and binary-search the sorted ranges, or stop at a budget of ranges × letters.

**Round 1 parts**

| Part | State |
|---|---|
| C1 | Closed: the walk stops at 2^20 |
| C2 | Closed for strokes and clips, open for fills (finding 6) |
| C3 | Not closed (findings 1 and 2) |
| E1 to E3 | Closed |
| F1 to F3 | Closed |
| G2 | Closed for counts, not for work (finding 7) |

**Worst cases after the budgets** (estimates from the code)

| Part | Cost |
|---|---|
| Walk memory | About 126 MB of runs and 21 MB of letters, more while the vectors grow. Two generations can live during a compile. The comment at `:266-269` counts only the letters. |
| `make_lines` | At most 64 lines looked at per letter, under a few seconds |
| Render retries | At most 4 per page, evicted between tries; one page can pass the answer budget by its own tries |
| Frame recursion | Bounded by Typst's layout depth |

**Checked, no problem found**
- **Access:** the ticket is taken before the path check, and `close_folder` runs after the gate changes. A document of a closed folder is refused both when stored and when answered.
- **Package gate:** the typing flag lives only under the compile gate, is released on a panic, and never lets a download past `packages_online`.
- **Arguments:** offsets, pages, revisions and coordinates are clamped or refused. NaN cannot reach the line sort, because `Scalar::new` maps it to 0.
- **Panics:** the gate and shown locks recover from poisoning, and a failed `OnceLock` init stays empty.
- **Answers:** file names are root-relative or package-relative, and the new errors carry no path.
- **Dependencies and permissions:** no new dependency, capability or permission.

## Not checked
- No timing, memory or stack depth was measured; I had read access only. The figures come from the code and the budgets.
- The actual depth margin of finding 4, as said there.
- What the later page does with `hit.link`. The prototype only shows it as text; whoever opens it must check the scheme.
- Time in `typst-render` and `page_guard` on shared frames. Both are older than this diff.

## Verdict
CHANGES
