<!-- report 1, 2026-12-27T03:07:18.991Z -->

I re-checked points D to G of the round 1 fix list against the code at 87a3d5c. All of them are really fixed, and no blocker or major remains in my part.

## Findings

1. `<main checkout>/.claude/worktrees/review-0027-3-r2/src-tauri/src/page_pixels.rs:412`, `:470` with `<main checkout>/.claude/worktrees/review-0027-3-r2/src/lib/prototype/PagePrototype.svelte:238` | minor | Failed tries now use up the answer's pixel budget. Pages after the failing one are left out by the `break`, and are named neither in `patches` nor in `undrawn`. The prototype's `fill()` stops as soon as nothing was painted.
   - **Failure scenario:** Two A4 pages are in view at a density above about 5.1 (200% zoom on a pixel ratio 2 screen is 5.33). The student scrolls, so `fill()` asks for both. The renderer fails on all four tries of the first page, which counts about 4 × 14.2M pixels of the 67M budget. The second page would pass the budget and is skipped.
   - **Result:** `fill()` gets no patches and one undrawn page, `paint` returns 0, and the loop ends. The healthy second page stays blank, with no reason given, until the next scroll or compile. In the spike, `look()` (`spikes/slint-gate/src/page/worker.rs:303`) asks for the failing page again every time, so its neighbour stays missing there.
   - **Before this change:** the failing page used none of the budget.
   - **Lines that cause it:** `*answer += pixel_count(page, density);`, `if drawn + count > self.answer_budget { break; }` and `if (paint(...) === 0) break;`
   - **Suggested fix:** In `fill()`, stop only when the answer has neither patches nor undrawn pages. `lacks()` already leaves an undrawn page out of the next request. Tell the author of task 5 that a page in neither list means "ask again". The Rust accounting can stay, because fix E1 asked for it.
   - **Why not major:** it needs a page that fails at all four densities plus a high zoom, and only the dev page and the spike use these answers today.

### Round 1 points checked in the code
- **D (byte order mark):**
  - `Mark` shifts offsets in and out for the caret, click, move and rectangle lookups.
  - It also covers the note's diagnostics and the failed compile path. typst-kit 0.15.1 does strip the mark.
- **E1:** each failed try is counted, and may evict, before the next one. Its pixels count against the answer.
- **E2:** a clamped density is tried once. Typing starts from the try that drew the held picture, and a whole picture starts from the first try.
- **E3:** a tile under one pixel answers `renderer`.
- **F1:** `folder_key` follows the same rule as `settings::same_folder_path`, for both the drop and the closed map.
- **F2:** `close_folder` runs after the root and the gate have changed, also when the baselines lock is poisoned.
- **F3:** the world is put back before `StaleRevision` is returned.
- **G1 and G2:** all four lookups run in `spawn_blocking`. Too many ranges or rectangles is an error, not a cut.

### Races, locks and downloads
- **Ticket:** it is taken before the path check. A close during the check, the compile or the draw leaves no page behind.
- **Lock order:** gate, then world, pictures and shown one at a time. The shown lock is never held across a compile or a draw, and no path takes two locks in the other order.
- **World:** there is no early return between taking the world and putting it back.
- **Download gate:** the typing flag is set only while the compile gate is held and is cleared before the gate is released, also after a panic. Every compile that can download goes through that gate, so a typing compile downloads nothing, and it cannot block a settled compile or an export.
- **TypeScript:** the wrappers in `api.ts` match the bindings in argument order and types.
- **Spike:** the edits are only what the changed signatures and the new caret top need.

### Criteria
- **Met in my part:** 16, 34, 35 (the Rust half), 44, 51 (code and tests untouched by this diff) and 52. The "refused page is still shown or says why" part of the task row is also met.
- **Engine and command side only:** 17 to 20, 22 and 25. These commands only hand over, and their substance is in `page_map.rs`.

## Not checked
- **Test runs:** I cannot run anything. The green counts, the 62 red assertions, the per-test breaks and the freshness of `bindings.ts` are taken from the description. I read the tests in my part and found none that cannot fail.
- **Criterion 53:** no app window numbers for this head were handed over. The new `caret_ms` timing exists, but I have no measured value for it.
- **`page_map.rs`:** I read only the parts my files call. Its line and caret rules belong to the other reviewer.
- **Memory inside SVG and PDF pictures:** this is the condition of task 5 and out of scope here.

## Verdict
APPROVE
