# Latency report for spec 0027, task 2

## Verdict: no-go against D1

Over 720 characters (603 letters and 117 spaces) typed one at a time into the heavy fixture in the real app window, the time from
key press to the new page on screen was a **median of 247 ms** and a **95th percentile of 344 ms**
(maximum 595 ms). D1 says: "Above 100 ms, for the median or the 95th percentile, stop and ask the
user." Both are above 100 ms, at each of the three places. **Stop and ask the user.** The fallback
for a median of 50 to 100 ms (draw the typed letter at once) does not apply.

Two parts are each above 50 ms:

- **Compile** is the largest: median 152 ms, 95th percentile 205 ms.
- **Image decode and paint** comes second: median 65 ms, and 124 ms on the first page. This is the
  SVG path of D11. Writing the SVG in Rust is cheap (7 ms). Loading and drawing it is not.

So a bitmap renderer (D11) alone would not pass the gate, since compile alone is above 100 ms.
A faster compile alone would not be enough on the first page either, where the other stages come
to about 150 ms.

## Machine and method

- CPU: AMD Ryzen 5 3600 (6 cores, 12 threads). RAM: 16 GB. GPU: AMD Radeon RX 9060 XT.
  Windows 11 Pro, version 10.0.26300.
- Fixture: `src-tauri/fixtures/heavy-30-pages.typ`, 31 A4 pages with the default PDF settings
  (2.5 cm margin, page numbers), 22 charts of two 1200 segment curves and 150 markers each.
- The Rust part was a release build. The page was served by the Vite dev server, so Svelte ran in
  its development mode.
- No `cargo` or `rustc` process was running when the window measurement started.
- The window was restored, set topmost and brought to the foreground. The page recorded that it
  stayed visible for the whole run (hidden 0 times) and had the focus at the end. Its animation
  frames came every 13.3 ms (median), so they were not throttled. Its inner size was 1280 x 820
  CSS pixels at a device pixel ratio of 1.
- **Key press** is the moment the benchmark inserts the letter into the hidden CodeMirror.
  **On screen** is the `renderTime` that Element Timing reports for the new picture, or the second
  animation frame after the DOM update when it reports none. Ending every letter at that second
  frame instead gives a median of 226 ms and a 95th percentile of 317 ms: the verdict is the same.
- At each place the benchmark first types 11 warm up characters, then 240 characters one at a
  time, each after the previous picture is on screen (201 letters and 39 spaces, all measured),
  then a burst of 60 at 10 a second. One compile runs at a time and the newest text wins.
- In this harness compile and paint run in series: the next compile starts only after the earlier
  picture is decoded, two animation frames have passed and the wait for Element Timing is over
  (up to 250 ms more when it reports nothing). An implementation that overlaps them would get
  lower burst totals. The single letter numbers are not affected.

### Commands

```sh
cargo test --release --locked --manifest-path src-tauri/Cargo.toml -- --ignored --nocapture typeset_latency
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib -- --ignored --nocapture typeset_jump_table
```

The window numbers, in PowerShell:

```powershell
$env:VITE_PAGE_PROTOTYPE = "bench"
bun run tauri dev --release
```

The page needs one draft to exist, only to have a folder to compile in. It saves nothing. The
results appear at the bottom right of the window and in `window.pageBench`. For this report the
command also had `--config` with `{ "identifier": "app.wysityp.prototype" }`, so the app used its
own empty config folder, which was removed afterwards. The numbers were read through the WebView2
remote debugging port (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`).

With `VITE_PAGE_PROTOTYPE=1` the page does not type by itself and can be used by hand.

## Window measurements

All times are milliseconds, as median / 95th percentile / maximum. The stages are measured per
letter, so their medians do not add up to the median of the total.

### Single letters

| Stage | First page (1) | Middle page (15) | Last page (31) | All 720 |
|---|---|---|---|---|
| **Total** | 304 / 412 / 595 | 240 / 333 / 558 | 199 / 276 / 439 | **247 / 344 / 595** |
| Compile | 150 / 189 / 385 | 155 / 210 / 429 | 150 / 209 / 387 | 152 / 205 / 429 |
| SVG (with page hashes) | 8.4 / 10.3 / 14.7 | 7.4 / 9.7 / 19.8 | 4.3 / 6.0 / 7.4 | 7.4 / 9.6 / 19.8 |
| Other Rust | 6.2 / 10.9 / 27.4 | 6.7 / 9.0 / 22.4 | 6.5 / 8.3 / 12.0 | 6.5 / 9.4 / 27.4 |
| Transfer to the page | 12.1 / 17.8 / 105 | 9.0 / 12.4 / 143 | 7.7 / 9.6 / 52 | 9.1 / 14.3 / 143 |
| Image decode and paint | 124 / 148 / 193 | 65 / 80 / 132 | 31 / 43 / 48 | 65 / 135 / 193 |
| SVG sent, KB | 697 / 708 / 709 | 309 / 318 / 319 | 122 / 132 / 133 | 309 / 706 / 709 |

"Other Rust" is the rest of the engine call: keeping the sources for lookups, the caret lookup and
the cache eviction. "Transfer" is the whole `invoke` round trip less the time inside the engine,
so it holds the command dispatch, the read of the PDF settings and the serialisation both ways.
One picture was sent for every letter (maximum 1).

### Burst of 10 letters a second

| | First page | Middle page | Last page | All 180 |
|---|---|---|---|---|
| **Total** | 480 / 768 / 899 | 379 / 496 / 555 | 348 / 517 / 643 | **386 / 643 / 899** |
| Of which waiting for the earlier picture | 158 / 391 / 570 | 118 / 247 / 305 | 120 / 249 / 392 | 139 / 304 / 570 |

This harness does not keep up with 10 letters a second: a picture takes longer than the 100 ms
between keys, so letters pile up and appear in groups.

### Cross check with real key events

45 key events sent through the debugging port on the last page, timed from the `keydown` event by
a script outside the page: median 214 ms, 95th percentile 235 ms, maximum 314 ms. This agrees with
the benchmark's last page (199 ms median).

## Rust measurements

Output of the `typeset_latency` test (release, `lto`, packages off):

```
first: page 1 of 31, open 858 ms, SVG of that page 704 KB
  compile: median 162.7 ms, p95 238.2 ms, max 992.6 ms
  hash and SVG: median 8.3 ms, p95 12.6 ms, max 27.2 ms
  whole call: median 177.3 ms, p95 254.4 ms, max 1020.5 ms
  240 keystrokes: 240 pictures sent, 1.0 pages changed per keystroke
middle: page 15 of 31, open 249 ms, SVG of that page 296 KB
  compile: median 196.3 ms, p95 233.4 ms, max 346.9 ms
  hash and SVG: median 8.5 ms, p95 10.7 ms, max 13.3 ms
  whole call: median 211.6 ms, p95 250.4 ms, max 366.3 ms
  240 keystrokes: 240 pictures sent, 1.0 pages changed per keystroke
last: page 31 of 31, open 320 ms, SVG of that page 109 KB
  compile: median 183.2 ms, p95 262.6 ms, max 441.6 ms
  hash and SVG: median 4.6 ms, p95 7.0 ms, max 11.2 ms
  whole call: median 195.3 ms, p95 275.5 ms, max 456.9 ms
  240 keystrokes: 240 pictures sent, 1.0 pages changed per keystroke
```

"Open" for the first place includes a cold engine.

The compile times of this test are higher than those of the window run for the same places and
characters (medians of 163 to 196 ms against 150 to 155 ms). This was not investigated.

## Where the time goes

Extra information, not part of the gate. It was taken in the same release app through
`typeset_note`, by a script that is not in the repository. The variants change the fixture in
memory only.

Compile time, median of 30 one letter edits on the first page, no picture drawn:

| Variant of the fixture | Pages | Compile |
|---|---|---|
| As it is | 31 | 159 ms |
| Without the outline | 30 | 149 ms |
| Without the outline and heading numbering | 30 | 99 ms |
| Without page numbers | 31 | 156 ms |
| Charts replaced by empty boxes | 31 | 26 ms |
| First three sections only | 3 | 13 ms |

The charts drive the compile time, although no letter changes them: the same 31 page note without
their content compiles in 26 ms, so the length of the note is not the cause. The costs interact.
Dropping heading numbering saves about 50 ms while the charts are there, but with the charts gone
the outline and the numbering are still in the note and the whole compile is 26 ms.

A faster compile would not remove the second cost: image decode and paint alone is over 50 ms on
pages 1 and 15 (medians of 124 and 65 ms in the window run).

Loading one page picture, median of 20, from the moment the blob is made:

| Page | SVG | `<use>` elements | `decode()` | On screen, decoded first | On screen, without `decode()` |
|---|---|---|---|---|---|
| 1 (outline) | 704 KB | 4465 | 77 ms | 122 ms | 132 ms |
| 15 | 296 KB | 1813 | 30 ms | 67 ms | 55 ms |
| 31 | 110 KB | 627 | 9 ms | 28 ms | 27 ms |

The cost grows with the number of glyphs on the page. Decoding ahead does not remove it. A page of
text dense like the outline cannot be shown within 50 ms this way, even with a free compile.

## What `typst-ide` answers (criterion 9)

Output of the `typeset_jump_table` test. The note is the constant `CASES` in
`src-tauri/src/page_map.rs`. Offsets are bytes. "Cursor offset" is what was given to
`jump_from_cursor`, and the place a case is about. Coordinates are points.

| Case | Cursor offset | `jump_from_click` | `jump_from_cursor` |
|---|---|---|---|
| word (on `e` of `Pierwsze`) | 65 | offset 65, before `erwsze s` | page 1 at 70.9, 155.9 |
| Polish letter `Ł` | 81 | offset 81, before `Łódź ora` | page 1 at 70.9, 155.9 |
| space between words | 88 | offset 88, before ` oraz ko` | page 1 at 70.9, 155.9 |
| trailing space | 101 | none | none |
| empty line | 103 | none | none |
| after `- ` | 122 | none | none |
| after `= ` | 126 | none | none |
| after `*` | 135 | offset 135, before `mocnym* ` | page 1 at 98.9, 235.9 |
| empty table cell | 192 | none | none |
| image | 197 | offset 197, before `image(by` | none |
| shape (filled `rect`) | 342 | offset 342, before `rect(wid` | none |
| link | 414 | link `https://typst.app` | page 1 at 70.9, 369.9 |
| outline entry | 46 | place on page 1 at 71, 130 | page 1 at 83.9, 96.3 |
| the heading itself | 46 | offset 44, before `Tytuł ro` | page 1 at 83.9, 96.3 |
| numbered item's number | 424 | none | none |
| text from a loop | 458 | offset 458, before `pętla ]\n` | page 1 at 70.9, 410.8 |
| text from an included file | 469 | offset 0 in included.typ, before `Tekst z ` | none |

The last row's cursor offset is the `#include` line of the note. `page_caret` looks in the note
only.

## D19: one source text in two places

The assumption does not hold with `jump_from_cursor` alone. It returns at most one place per page,
the first one in the page's drawing order. In the table's note the heading glyphs are at two
baselines on page 1 (96 pt in the outline, 140 pt in the heading), and only the outline one comes
back. A caret typed into a heading that shares a page with the outline is drawn in the outline.
The prototype takes the last page's answer, which helps only when the two are on different pages.
Choosing the clicked or nearest place needs the frame walk of task 3.

## D21: `typst-ide` beyond the three signatures

Confirmed:

- A click on an image or a filled shape answers with the offset of its code.
- A click on a link answers with its target (an address, or a place in the document for an outline
  entry), never with the offset of its text. Putting the caret into link text needs the frame walk.
- A click on included text answers with that file and its offset. A click on text from a loop
  answers with the place in the loop body.

Corrected:

- A plain frame walk cannot read **every** glyph's source place. Glyphs Typst generates have no
  span: page numbers, the outline's numbers and dots, list markers, heading numbers and numbered
  item numbers. A click on a numbered item's number answers nothing.

Also found:

- `jump_from_cursor` uses the syntax node of the text and ignores the place inside it. It answers
  with the **start of the text run**, so on a word in the middle of a line the caret is drawn at
  the start of the line. Task 3 cannot build the caret on it.
- It answers nothing for every place with no text node: spaces at a line end, empty lines, empty
  items and cells, images and shapes.
- Hashing page frames was stable enough to send only changed pages: the Rust test counted 1.0
  changed pages per keystroke on average (rounded to one decimal) at each of the three places.

## Investigation after the no-go

Added after the verdict above, which stands for the code in this branch. The question was whether
the two large costs can be removed. Both can, for this fixture. Nothing here is in the branch: the
code was temporary.

### Compile: the cause is `figure`, not the charts

A `figure` with no `kind` searches its whole body for a table, a raw block or an image, to choose
the kind (`query_first_naive` in `typst-library` 0.15.1, `model/figure.rs`; the same code was on
Typst's `main` branch). A chart drawn from shapes holds none of them, so every one of its curve
segments is visited, several times per letter, for all 22 charts. A trace of one letter showed
135 of 161 ms in `realize`.

Median compile time of one letter on the middle page, Rust only, release build without `lto`:

| Variant of the fixture | Compile |
|---|---|
| As it is | 184 ms |
| `#set figure(kind: image)` added | 28 ms |
| Charts outside `figure` | 28 ms |
| Chart bodies behind `context` | 31 ms |
| Charts replaced by empty boxes | 23 ms |
| Charts drawn with CeTZ 0.4.2 and cetz-plot 0.1.3, inside `figure` | 45 ms |
| Charts drawn with Lilaq 0.5.0, inside `figure` | 187 ms |

- The note cannot be given the `#set` line by the app: it would number a figure that holds a
  table as a picture.
- A patch of a few lines that memoizes the search (`comemo`) made the unchanged fixture as fast as
  the `#set` line does (40 to 44 ms against 42 to 44 ms, side by side, in a slower build than the
  table's). It was not measured in the window, and it would mean carrying a patched
  `typst-library` until Typst has a fix.
- Lilaq has another cause, which this patch does not touch. Its time is spread over evaluation,
  page layout and introspection.

### Picture: a bitmap is fast enough

`typst-render` 0.15.1 draws one page of the fixture in 1 to 3 ms (1.33 and 2 pixels per point),
and one typed letter changes a rectangle of 14 to 65 KB of raw pixels. The temporary path kept the
last pixels of each page in Rust, sent the changed rectangle as a binary answer and drew it on a
canvas with `putImageData`.
In the window, drawing, comparing and copying the pages in view took a median of 6 ms at 1.33
pixels per point and 13 ms at 2.

In the app window, 360 single letters per row (120 at each of the three places) and a burst of 60 at
each place. Every row ends a letter at the second animation frame, so the SVG row is comparable
with the 226 and 317 ms given under "Machine and method", not with 247 and 344 ms. Release build
without `lto`, window visible and focused throughout, 13.4 ms frames.

| Picture | Note | Single letters: median / p95 / max | Burst: median / p95 |
|---|---|---|---|
| SVG, as in the branch | with the `#set` line | 103 / 184 / 279 ms | 154 / 340 ms |
| Bitmap, 1.33 px per pt | as it is | 199 / 226 / 332 ms | 325 / 423 ms |
| **Bitmap, 1.33 px per pt** | with the `#set` line | **79 / 79 / 106 ms** | 67 / 81 ms |
| Bitmap, 2 px per pt | with the `#set` line | 79 / 79 / 119 ms | 72 / 85 ms |

With both changes the fixture falls in D1's middle band: a go only with the typed letter drawn at
once. It is not under 50 ms.

Neither change is enough alone. A bitmap renderer is a new library, which D11 leaves to the user.

## Task 2a: bitmap pages in the app window (criterion 53)

With the memoized search for a figure's kind (D24) and pages drawn as bitmaps (D11), the heavy
fixture, unchanged, meets the limit of criterion 53 on a calm machine: a **median of 66 ms** and a
**95th percentile of 66 ms** from key press to the new picture, at 1.33 and at 2 pixels per point,
over 720 characters each, 603 letters and 117 spaces (maximum 186 ms). That is above D1's 50 ms, so
task 6a (draw the typed letter at once) still applies. Under load from another project's tests the
limit was missed, see "Other runs".

### Method

- The same machine, fixture, three places, 11 warm up characters, 240 characters one at a time and
  a burst of 60 at 10 a second as above, in the real app window of 1280 x 820 CSS pixels at a
  device pixel ratio of 1. The note is put back to the fixture before the second density.
- The Rust part was a release build with `lto`, as configured, now with `panic = "unwind"`. The
  page came from the Vite dev server. Commands as above, with `VITE_PAGE_PROTOTYPE=bench`,
  `--release`, the `--config` identifier `app.wysityp.prototype` and the WebView2 debugging port.
  Its two app folders were removed afterwards.
- The benchmark sets the density itself. At 1.33 pixels per point (96/72) a picture pixel is a
  screen pixel. At 2 the browser scales the picture down.
- **On screen.** A canvas has no Element Timing, so a letter ends at the **second animation frame
  after the last pixels it needs were put on a canvas** with `putImageData`. This compares with
  the second frame numbers of task 2 (226 / 317 ms for SVG), not with its 247 / 344 ms. Totals
  gather on whole frames: 66 ms is five frames of 13.3 ms.
- A sample ends only once the pages in view and the caret's page are painted. No sample needed a
  further request for that, and none ended without the caret's page.
- The window was visible and focused (hidden 0 times), and frames came every 13.4 ms.
- Processor load, the app's own included, was sampled every 5 s: median 31%, maximum 91%, and no
  other build or test run in any sample.

### Single letters

All times are milliseconds, median / 95th percentile / maximum.

At 1.33 pixels per point:

| Stage | First page (1) | Middle page (15) | Last page (31) | All 720 |
|---|---|---|---|---|
| **Total** | 66 / 66 / 106 | 66 / 66 / 93 | 66 / 66 / 66 | **66 / 66 / 106** |
| Waiting for the earlier picture | 0.1 / 0.2 / 0.2 | 0.1 / 0.6 / 0.7 | 0.1 / 0.1 / 0.2 | 0.1 / 0.5 / 0.7 |
| Compile | 25 / 28 / 59 | 25 / 36 / 38 | 36 / 37 / 41 | 26 / 37 / 59 |
| Hash, draw and compare | 5.2 / 5.7 / 14 | 4.8 / 7.2 / 15 | 6.2 / 6.3 / 6.5 | 5.3 / 7.0 / 15 |
| Other Rust | 5.8 / 6.9 / 7.5 | 5.9 / 7.6 / 8.4 | 7.2 / 7.6 / 7.8 | 6.1 / 7.5 / 8.4 |
| Transfer to the page | 5.1 / 5.7 / 20 | 5.4 / 6.9 / 14 | 5.9 / 6.4 / 7.7 | 5.5 / 6.5 / 20 |
| Draw on the canvas | 1.1 / 1.4 / 1.7 | 1.1 / 1.6 / 1.8 | 1.1 / 1.7 / 1.9 | 1.1 / 1.6 / 1.9 |
| Wait for the second frame | 24 / 25 / 25 | 23 / 25 / 26 | 10 / 23 / 25 | 22 / 25 / 26 |
| Pixels sent, KB | 18 / 80 / 2125 | 20 / 170 / 1125 | 15 / 76 / 80 | 15 / 80 / 2125 |

At 2 pixels per point:

| Stage | First page (1) | Middle page (15) | Last page (31) | All 720 |
|---|---|---|---|---|
| **Total** | 66 / 66 / 186 | 66 / 66 / 102 | 66 / 66 / 66 | **66 / 66 / 186** |
| Waiting for the earlier picture | 0.1 / 0.2 / 0.2 | 0.1 / 0.6 / 0.7 | 0.1 / 0.1 / 0.2 | 0.1 / 0.5 / 0.7 |
| Compile | 35 / 37 / 103 | 33 / 36 / 39 | 35 / 37 / 39 | 35 / 37 / 103 |
| Hash, draw and compare | 10 / 11 / 28 | 8.3 / 11 / 20 | 8.4 / 8.8 / 9.6 | 8.5 / 11 / 28 |
| Other Rust | 7.1 / 7.6 / 9.4 | 6.7 / 7.5 / 7.8 | 7.2 / 7.6 / 8.9 | 7.1 / 7.6 / 9.4 |
| Transfer to the page | 5.7 / 7.0 / 43 | 5.8 / 8.9 / 26 | 5.9 / 6.6 / 7.5 | 5.8 / 7.2 / 43 |
| Draw on the canvas | 1.1 / 1.7 / 2.2 | 1.1 / 1.7 / 1.9 | 1.1 / 1.7 / 1.9 | 1.1 / 1.7 / 2.2 |
| Wait for the second frame | 7.0 / 21 / 22 | 11 / 20 / 26 | 8.4 / 22 / 23 | 8.4 / 21 / 26 |
| Pixels sent, KB | 39 / 180 / 4785 | 44 / 383 / 2533 | 32 / 168 / 181 | 33 / 181 / 4785 |

"Draw on the canvas" is from the answer to the last `putImageData`, with the update of the page's
elements. "Transfer" now also holds writing the binary answer and reading its JSON header.

### Burst of 10 letters a second

| Total, median / p95 / max | First page | Middle page | Last page | All 180 |
|---|---|---|---|---|
| 1.33 pixels per point | 50 / 51 / 92 | 66 / 79 / 80 | 74 / 79 / 84 | **63 / 79 / 92** |
| 2 pixels per point | 74 / 80 / 117 | 70 / 80 / 84 | 66 / 79 / 79 | **71 / 80 / 117** |

The app keeps up with 10 letters a second: the 95th percentile of the wait for an earlier picture
is 1 ms.

### Other runs

Totals for all places, median / p95 / max. Runs 1 to 3 were on the build before the fixes of the
first review (`panic = "abort"`, no guard before drawing), runs 4 and 5 on the build after them.
The tables above are run 5.

| Run | Condition | Single, 1.33 | Single, 2 | Burst, 1.33 | Burst, 2 |
|---|---|---|---|---|---|
| 1 | Right after a release build, load not sampled | 66 / 93 / 145 | 66 / 92 / 186 | 75 / 88 / 114 | 67 / 85 / 143 |
| 2 | Another project's test run going, processor at or near 100% when checked | 132 / 212 / 733 | 131 / 172 / 412 | 225 / 330 / 376 | 197 / 280 / 444 |
| 3 | Calm, sampled, window not focused | 66 / 66 / 133 | 66 / 66 / 266 | 50 / 65 / 87 | 54 / 74 / 116 |
| 4 | Right after the release build, load not sampled | 66 / 92 / 171 | 66 / 93 / 159 | 68 / 80 / 119 | 77 / 92 / 139 |
| 5 | Calm, sampled | 66 / 66 / 106 | 66 / 66 / 186 | 63 / 79 / 92 | 71 / 80 / 117 |

Run 2 **misses** the limit at both densities: compile alone rose to a median of 83 ms. The margin
on this machine is real but it is not proof for a slow or busy laptop.

### The pictures stay right, and the app stays up

After the 1800 and more letters of run 1, the canvases of pages 1, 14, 15, 30 and 31, built from
changed rectangles, were compared with whole pictures from `page_pixels`: no byte differed. Page
2, which had changed while out of view, was left empty, not out of date.

In the release app of run 5, six notes were typeset whose first page cannot be drawn: a tile under
one pixel, tiled text, a flattening skew, an image and a gradient of 100000 pt, and a page 1e39 pt
wide. Each answer named the page as not drawn, and an ordinary note typeset after them was drawn.

Being able to catch a panic costs size: the release binary of `tauri dev --release` grew from 47.8
to 60.6 MB (12.9 MB, 27%).

The copy of `typst-library` differs from the released 0.15.1 crate in `src/model/figure.rs` only,
besides the added `LICENSE` and `WYSITYP-CHANGES.md` (`diff -rq` against the cargo registry; the
registry's `.cargo-ok` marker is not part of the crate).

Not measured: memory use, which belongs to criterion 45.
