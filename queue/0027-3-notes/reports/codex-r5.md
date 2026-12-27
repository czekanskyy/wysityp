1. src-tauri/src/page_map.rs:1325 | major | Rendered byte offsets are treated as original source offsets after text transformations, violating AC17. | In `#lower[İAB]`, lowercasing `İ` adds a UTF-8 byte. Clicking the rendered `a` targets the source `B`, so subsequent typing edits the wrong position. | Map transformed characters back to their original source ranges. Refuse ambiguous direct edits and test exact offsets after case conversion and `#show` replacements.

2. src-tauri/src/page_map.rs:1248 | major | The overflow check misses wrapped text whose Typst span offset has overflowed to zero. | In a single paragraph containing `"abc "` repeated 17,000 times, Typst 0.15.1 converts span offsets beyond 65,535 to zero. Wrapped lines have small local glyph ranges, so `told` accepts them and clicks near the paragraph’s end can target its beginning. | Detect ambiguous offsets in oversized text nodes and reconstruct them reliably or refuse the lookup. Add a wrapped-paragraph regression test.

3. src-tauri/src/page_map.rs:3102 | major | Column navigation performs a full line search for every horizontally disjoint candidate, allowing quadratic work. | Pressing Up on the first line of a tall page containing 50,000 short lines indented to its right can require approximately 1.25 billion comparisons despite the frame-walk budget. | Enumerate candidate lines and compare their precomputed run indices directly.

4. src-tauri/src/page_map.rs:3198 | major | Selection rectangles include unselected text and entire partially selected ligatures, violating AC25. | Selecting the definition’s `A` in `#let v = [A]` followed by `#v keep #v` highlights `keep` as well. Selecting only `f` in an `fi` ligature highlights both letters. | Merge only contiguous selected visual intervals and clip partially selected glyphs using the existing fractional caret stops.

5. src-tauri/src/page_pixels.rs:412 | major | Density retries can exceed the per-answer pixel budget because the limit is checked only before entering `attempt`. | The regression test at typst_engine.rs:2436 permits four approximately 500,000-pixel attempts against a 1,500,000-pixel budget. Large pages can similarly exceed the production limit. | Check remaining capacity before each actual rendering attempt, using that attempt’s density. Defer pages that cannot fit.

6. src-tauri/src/page_map.rs:2259 | minor | Blank lines between a column break and a page break lose their column position, violating AC18. | In the existing fixture at line 6262, the blank line belongs in column two, but `top_left` places its caret over `a` in column one. The test checks only the page number. | Preserve the resolved column origin and assert both coordinates in the regression test.

7. src-tauri/src/page_map.rs:2373 | minor | Trailing spaces following a hidden closing marker do not advance the caret. | In `*abc*   `, every position after the closing `*` has the same horizontal coordinate because the marker contributes no drawn width. | Determine the base position first, then independently add the trailing whitespace width and clamp to the page.

8. src-tauri/src/page_map.rs:2945 | minor | Home and End treat picture-anchored carets as empty lines, violating AC22. | Pressing Home immediately after the inline image in the fixture at line 4814 leaves the caret after the image instead of moving it before `Ala`. | Preserve the containing line identity for picture anchors while retaining the existing behavior for genuinely empty lines.

9. src-tauri/src/page_map.rs:3150 | minor | Selection lookups silently inherit the bitmap transport limit of 32 pages. | Selecting all text across 33 one-line pages and requesting rectangles for pages 0–32 returns no highlight for page 32, despite remaining well within the rectangle budget. | Process the complete requested page interval under the selection-specific limits or return `too-many-rectangles` explicitly.

10. src/lib/prototype/PagePrototype.svelte:276 | minor | Every prototype compile is marked settled, bypassing the typing download guard required by AC35. | With online packages enabled, typing an uncached import triggers a network request immediately through the document-change listener at line 552. | Send `settled: false` for typing requests and schedule a settled compile after the 350 ms pause.

Static review only. No tests were run or files changed.

CHANGES
(node:30256) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true can lead to security vulnerabilities, as the arguments are not escaped, only concatenated.
(Use `node --trace-deprecation ...` to show where the warning was created)
delegate: Codex model astra -> gpt-6.3-astra.
EXIT 0

[exited with code 0]
