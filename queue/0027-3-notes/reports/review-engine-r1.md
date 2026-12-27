<!-- report 1, 2026-12-27T00:34:39.054Z -->

## Findings

1. `src-tauri/src/typst_engine.rs:635` (also 615-621) | **major** | Offsets are wrong for a note that starts with a UTF-8 BOM, and the two answer paths disagree.
   - **Cause:** `files::read_note` keeps the BOM in `text`, and the page counts it. `typst-kit` strips it before building the `Source` (`files.rs:209-223`, `bytes.strip_prefix(UTF8_BOM)`). `Shown` therefore holds text 3 bytes shorter than the buffer. The new failed-compile path parses the unstripped text: `Source::detached(request.source.as_str())`.
   - **Scenario:** A note saved as "UTF-8 with BOM" contains `\u{feff}Zażółć`.
     - `page_hit` returns offsets 3 bytes too small, so the caret lands left of the clicked letter and typing goes there.
     - `page_caret`, `page_move` and `page_rects` read page offsets 3 bytes too far. When that falls inside a Polish letter, `Shown::caret` fails `is_char_boundary` and returns neither place nor code, so the caret disappears.
     - After a failed compile, `code` uses the other coordinate system.
   - This breaks criteria 17, 18 and 34 for such notes. `page_hit` and `page_caret` inherit part of it from task 2. The failure path and the two new lookups are from this diff. No test covers it.
   - **Fix:** Pick one coordinate system. For example, keep the BOM length in `Shown`, add it to every outgoing offset and subtract it from every incoming one. Apply the same rule to the failed-compile `Source`. Add a test with a BOM and Polish letters for both paths.

2. `src-tauri/src/page_pixels.rs:255` | minor | A successful retry drops the cache cost of the failed tries, and the answer budget counts the wrong size.
   - **Cause:** `Some((width, height, rgba)) => return Ok((width, height, rgba, buffers))` discards `failed`. Only the `Err` arm of `draw` counts those buffers, although its comment says "A failed try has cached what it drew before it failed". Separately, `drawn += count` (line 414) uses the pixels at the asked density, not the size drawn.
   - **Scenario:** A page has photos followed by text with a 10pt tiling, at density 1.333. Try 1 caches the resized photos and then panics on the text. Try 2 caches them again at 1.015 times the density. Only the second set is counted.
     - While zooming or scrolling through `page_pixels`, with no compile to evict, the caches grow to about twice the intended budget. If only the 1.03 try succeeds, it is up to four times.
     - One answer can also exceed `MAX_ANSWER_PIXELS` by up to 6%.
   - **Fix:** Return `failed` with the success too and count it. Add `width * height` to `drawn`. Add a test with `with_cache_budget` on a page that needs a retry.

3. `src-tauri/src/page_pixels.rs:250` | minor | Nothing remembers which try worked or that all failed, so every keystroke repeats the failed renders.
   - **Scenario:** A note has the `#skew(ax: 45deg, ay: 45deg)[...]` case at the end of a heavy page in view. Each letter now runs four guard walks and four renders up to the panic, where it was one, with the engine gate and the pictures lock held. That works against the 100 ms limit of D1.
   - When the page is already at its size bound, tries 1.0, 1.015 and 1.03 all clamp to the same density, so two of them repeat a known failure.
   - **Fix:** Skip a try whose clamped density was already tried. Remember the working factor per page and start with it.

4. `src-tauri/src/page_pixels.rs:259` | minor | A tile too small to draw is reported as `too_large`.
   - **Cause:** `page_guard::tiling` returns false for `count == 0`, so `failed` stays empty and the reason becomes `TooLarge` ("It asks for too much memory or is too large").
   - **Scenario:** A 1pt hatch viewed at density 0.33 rounds to 0 pixels in all four tries. The page is undrawn and the student is told it is too large, when zooming in would fix it. Task 3 asks that a refused page "says why". The test `a_tile_under_one_pixel_leaves_its_page_undrawn` pins the wrong reason.
   - **Fix:** Let the guard tell "nothing to draw into" apart from "over the limit", and map the first to `Renderer` or its own reason.

5. `src-tauri/src/typst_engine.rs:479` and `:626` | minor | The folder comparison is case-sensitive, and the two paths are canonicalised at different times.
   - **Cause:** `close_folder` gets the root stored when the folder was opened. `typeset` gets `files::canonical_root(root)` recomputed on each call (`access.rs:140`), which returns the casing now on disk.
   - **Scenario:** Open `C:\Wyklady`, rename it to `C:\wyklady` in Explorer, type a letter, then close the folder. `root == folder` is false, so the page is not dropped and `page_pixels`, `page_hit` and `page_caret` still answer for a closed folder. The `closed` map misses for the same reason, so a compile in flight is not refused either.
   - **Fix:** Compare with the existing `settings::same_folder_path` rule, or normalise the key in `close_folder` and in the slot.

6. `src-tauri/src/commands.rs:329` and `:226` | minor | An early return on a poisoned baseline lock skips `close_folder` for good.
   - **Cause:** `slot.take()` or `slot.replace(...)` runs first, then `baselines(state)?` can return before the engine is told.
   - **Scenario:** A panic while `note_baselines` is held poisons it. Closing the folder returns an error with the root already gone. A second close has `previous == None`, so the old folder's page stays readable. On a switch, the retry sees `previous == root` and skips the close too.
   - **Fix:** Take the baseline guard before changing the root, or call `close_folder` on every path once the root has changed.

7. `src-tauri/src/typst_engine.rs:626` | minor | A typeset whose page is rejected still answers as if it were shown.
   - **Scenario:** A compile of `a.typ` runs while the student closes the folder. The tab stays open as a loose note. The slot refuses the document, but the result still carries pages, patches and a caret. The page paints revision N and every lookup for N then answers `stale-revision` until the next typeset. Nothing in the answer says a new one is needed.
   - **Fix:** Return `StaleRevision` from `typeset` in that case, or add a flag to `TypesetResult`.

What I traced without a finding:
- **Typing gate:** The guard is dropped before the engine gate and also on a panic, so it cannot stay on. `render_note`, the export and formulas take the same gate, so none of them can be refused by it.
- **Stored refusals:** `FileStore::reset` clears the stored error, and `UniversePackages` does not keep a failed index. comemo re-asks the world, so a refusal does not survive into a settled compile.
- **Lock order:** No cycle. `close_folder` and `ticket` take only the slot lock.
- **Changed rectangle:** It is always computed from real pixels of equal width and length. A change of the drawn density gives either a correct rectangle or a whole page.
- **Shipped app:** `render_note` behaves as before.

## Not checked
- No test, build or lint was run. The green and red counts, the 27 spike tests and the breaks are taken from the description.
- The content of the first commit `36a521c` (tests plus stubs only). I had the file list, not its diff. The order of commits and the assertion messages fit red-to-green.
- Whether `src/bindings.ts` is byte for byte what the export writes. It matches the Rust types by reading.
- `page_map.rs` beyond what these findings needed. The other reviewer has it.
- The time of the lookups that run on the async runtime instead of `spawn_blocking` (`page_move`, `page_rects`, first `page_caret`) on the 30-page fixture.

## Verdict
CHANGES
