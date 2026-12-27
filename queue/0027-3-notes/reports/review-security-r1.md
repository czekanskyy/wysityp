<!-- report 1, 2026-12-27T00:34:59.843Z -->

## Findings

**1. `src-tauri/src/page_map.rs:443` (`Walk::frame`), reached from `:807` (`pages`), `:1161` (`hit`) and `typst_engine.rs:621` | major | The page walk has no size limit, and it expands frames that Typst shares.**
- **Cause:** Typst stores a repeated frame once behind an `Arc`. The walk writes a new `Item` of about 190 bytes for every glyph of every repetition, on every page, and keeps them all. `repeat` is capped at 1000 per level, but levels multiply.
- **Attack:** put this on a page after the ones in view:
  ```typst
  #box(width: 1000pt, repeat(gap: 0pt, box(width: 1pt, repeat(gap: 0pt, box(width: .001pt, text(size: .001pt, "x" * 100))))))
  ```
  - The document holds about 100,000 glyphs. The walk makes 10^8 items, about 19 GB by my count.
  - A failed allocation ends the process, and `catch_unwind` cannot stop that.
  - `typeset_note` with a caret triggers it with no click. The page guard never sees it, because it only checks pages that are drawn.
- **A click multiplies more:**
  - `:517` clones the whole curve of each shape, so a repeated curve with many segments is copied per repetition.
  - `:470-478` deep-copies all outer clip curves at each nested clip, and the items keep those copies.
  - `:1602` expands the stroke with no segment limit. kurbo may split each cubic into up to 256 pieces per side.
- **Context:**
  - A note can already exhaust memory inside the compile, for example with a huge `range(...)`. The attacker therefore gains a new path, not a new power.
  - It is still outside the exemption you listed. Drawing in a separate process (task 5) would not cover it, because this walk runs in the main process.
- **Fix:**
  - Count items during the walk and stop at a fixed budget for the whole document. Past it, lookups return no place.
  - Borrow shapes in the click walk instead of cloning them.
  - Keep clips as a parent-linked list.
  - Refuse the stroke test above a segment limit.

**2. `src-tauri/src/page_map.rs:567` (`marker`, called at `:597`), `:828`, `:1236-1242` | minor | Quadratic work chosen by the note.**
- **Attack on typing:** a note of about 300 KB with `#set page(height: auto)` and 100,000 lines of `- `. Each empty item scans all items of the page, about 10^10 steps. With a caret this runs inside `typeset` while the engine gate is held, so every later compile, export and formula waits. It repeats on each keystroke.
- **Attack on a click:** a click on empty space calls `code_at` for each letter of every all-code line. Each call walks the root's children from the start.
- **Fix:** index generated letters by baseline once per page, use a binary search for headings, and compute code ranges once per walk.

**3. `src-tauri/src/page_map.rs:1465` and `src-tauri/src/commands.rs:916` (`page_rects`) | minor | The number of ranges has no limit.**
- **Attack:** a hostile page sends 100,000 copies of `{start: 0, end: len}` (a few MB of JSON) with `first: 0, last: 4294967295`. Pages are capped at 32, but each range returns every line. At 60 lines a page that is about 77 KB per range, so over 7 GB before JSON encoding, and the app closes.
- **Also:** `page_hit`, `page_caret`, `page_move` and `page_rects` do this work directly on async worker threads. A few slow lookups can block all other async commands.
- **Fix:** refuse more than a fixed number of ranges, cap the total number of rectangles, and run the four lookups in `spawn_blocking` as `page_pixels` does.

**4. `src-tauri/src/page_pixels.rs:246-265` (`attempt`) | minor | The new retries multiply the cached memory limit by four.**
- **Cause:** `LIMITS.all` allows 1 GiB of cached textures per try. Each try uses another density, so its gradient and image buffers get new cache keys. They are counted and evicted only after all four tries (`:405-409`).
- **Attack:** a page with two gradient rectangles of about 11000pt by 11000pt, followed by `#skew(ax: 45deg, ay: 45deg)[#box[#box[x]]]`. Every try fills about 0.97 GB and then panics. The peak is near 4 GB, where it was 1 GB before this change.
- **Fix:** count and evict after each failed try, or hold the sum of all tries to `LIMITS.all`.

**5. `src-tauri/src/typst_engine.rs:479` and `:626` | minor | A closed folder is matched by exact path spelling.**
- **Cause:** the shown page stores the root that `AccessGate::resolve` canonicalizes again on each call. `close_folder` gets the path stored when the folder was opened.
- **Scenario:** the student opens `C:\Notes`, renames it to `C:\notes` in Explorer, and typesets. After the folder is closed, `root == folder` is false on the case-sensitive comparison. The lookups then keep answering for the closed folder instead of `stale-revision`. The page already had this data, so the harm is small, but criterion 44 fails.
- **Fix:** compare with the same case-insensitive rule as `settings::same_folder_path`, for both the drop and the `closed` map.

### Points with no finding
- **Lookup of a closed folder, races:** no finding. The ticket is taken before the path check and the folder is closed after the gate changes, so a late compile cannot bring the page back.
- **Lookup of a path the page may not read:** no finding. Lookups take no path, and `file` in a hit is only a virtual path or a package name.
- **Skipping the path check in `typeset_note`:** no finding. It uses the same `preview_target` as `render_note`, and the page cannot set the ticket or the root.
- **Network during typing:** no finding. Every compile holds the engine gate, the typing guard is released before it (also on a panic), and the refusal is not `NotFound`, so no index request follows.
- **`settled` against `packages_online`:** no finding. `settled: true` only removes the typing refusal, and the online flag is still checked.
- **Test-only parts of `packages.rs`:** no finding. The `Test` variant, the `downloader` field and both test constructors are under `#[cfg(test)]`.
- **Arguments of `page_move`, `page_caret`, `page_hit` and `page_pixels`:** no finding. Offsets are checked for range and character boundary, non-finite `x` and `y` are refused or ignored, and pages and density are bounded.
- **Link page and transforms:** no finding. The target page is checked against the page count, and non-finite or non-invertible transforms are skipped.
- **Dashes:** no finding. The stroke test drops them.
- **Logs and error messages:** no finding. `stale-revision` is a fixed text, and the change adds no log line.

## Not checked
- Nothing was run. The sizes and step counts come from reading the code and the crate sources.
- Stack depth: `index` and `empty_elements` recurse over the syntax tree, and a long chain such as `1+1+1+...` nests without the parser's depth limit. Typst recurses over the same tree, so I could not tell whether a length exists that Typst survives and these functions do not.
- Memory of `resvg`, `hayro` and glyph bitmaps, as you asked.

## Verdict
CHANGES
