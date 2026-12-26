# Gate of spec 0028

This file holds the reports of the gate. So far it has the part about the page (task 2). The source
editor (task 3) and the window, size, memory, start and CI (task 4) are added by those tasks, and
task 4 writes the verdict.

## The page (task 2)

**The page part of D1 holds on this machine.** From key press to the new page on screen, typed one
letter at a time into the heavy fixture in a real Slint window: a **median of 40 ms** and a **95th
percentile of 53 ms** at 1.33 pixels per point, and **53 / 54 ms** at 2, over 720 characters each.
The limit is 66 / 66 ms, today's numbers in WebView2 ([spec 0027, Task
2a](../0027-typeset-page-editing-latency.md#task-2a-bitmap-pages-in-the-app-window-criterion-53)).
The two ends of a measurement are not defined the same way in both apps, see "How it compares".

| Total, median / p95 / max, ms | Slint prototype | Tauri app, Task 2a |
|---|---|---|
| Single letters, 1.33 px per pt | **40 / 53 / 94** | 66 / 66 / 106 |
| Single letters, 2 px per pt | **53 / 54 / 93** | 66 / 66 / 186 |
| Burst of 10 a second, 1.33 px per pt | 46 / 52 / 60 | 63 / 79 / 92 |
| Burst of 10 a second, 2 px per pt | 50 / 56 / 73 | 71 / 80 / 117 |

### Machine and method

- AMD Ryzen 5 3600, 16 GB, AMD Radeon RX 9060 XT, Windows 11 Pro 10.0.26300, a 2560 x 1440 screen
  at 75 Hz (13.3 ms a frame) at 100% scaling.
- The prototype is `spikes/slint-gate/`: Slint 1.19.1, `winit` and Skia, `AutoVsync`, Typst 0.15.1
  with the memoized `typst-library`, `lto`, `panic = "unwind"`. The engine files of `src-tauri/src/`
  are included unchanged, only packages are off.
- Fixture `src-tauri/fixtures/heavy-30-pages.typ`, 31 pages, default PDF settings, its line breaks
  turned to LF as CodeMirror had them in Task 2a. The window is 1280 x 820.
- The method of Task 2a: three places (first, middle, last page), 11 warm up characters, 240
  characters of `zażółć gęślą jaźń ` one at a time, each after the previous picture is on screen,
  then a burst of 60 at 10 a second. The note is put back to the fixture before the second density.
- **Key press** is just before the letter is dispatched to the window as a Slint key event, which
  reaches the focused proxy. The way from Windows through `winit` to that point is not in the
  number. Task 2a started later still, at the insert into CodeMirror.
- **Presented** is when the draw of the first frame with the new strips has returned, present
  included. **On screen** is the first return of `DwmFlush` that began after that, waited for on a
  helper thread. Total ends there.
- The note is compiled and drawn on one engine thread. A sheet is a column of strips of 64 pixel
  rows, and only the strips a changed rectangle touches are uploaded again.
- No `cargo` or `rustc` process was running. The processor load was 3 to 10% just before the runs.
  It was not sampled during them, unlike in Task 2a. The usual desktop programs stayed open
  (OneDrive, T3 Code, Brave, Claude Code).
- The window stayed in front for all of each run: not in front at 0 checks, focus lost 0 times,
  occluded 0 times. Forced redraws came every 13 ms (median of 60). Scale factor 1.
- No tuning was done: these are the numbers of the first version that ran.

```sh
cd spikes/slint-gate
cargo build --release --locked
./target/release/slint-gate --bench --out bench.md
./target/release/slint-gate --keys
```

### How it compares with Task 2a

Task 2a ended a letter at the second animation frame after `putImageData`. The `DwmFlush` rule is
the closest match a native window has, but it is not proven to be the same moment: a second
animation frame starts when the frame after the one with the pixels begins, and `DwmFlush` returns
at the next composition. Neither includes the scan out to the screen. If the rule here ends one
whole frame (13.3 ms) earlier than Task 2a's, the fair numbers are about 53 / 66 ms at 1.33 and
66 / 67 ms at 2, which is at the limit and, at 2, one millisecond over it for the 95th percentile.
The cross check below reads the pixels from the screen itself and agrees with the totals, so the new
picture was in the composed desktop by then.

The Rust stages are the same work in both apps and cost about the same (compile 24 against 26 ms).
The time saved is after Rust: transfer to the page (5.5 ms), the canvas (1.1 ms) and most of the
wait for the second frame (22 ms) became handing over to the UI thread (0.1 ms), upload and draw
(1.7 ms) and the wait for the screen (2 to 3 ms in the median, up to 15 ms). Totals gather on whole
frames.

### Tables

The third of three runs, made with the committed code.
#### At 1.333 pixels per point

All times are milliseconds, median / 95th percentile / maximum.

##### Single letters

| Stage | first page (1) | middle page (15) | last page (31) | All 720 |
|---|---|---|---|---|
| **Total** | 40 / 53 / 94 | 40 / 53 / 54 | 40 / 53 / 54 | 40 / 53 / 94 |
| Waiting for an earlier compile | 0.3 / 0.6 / 0.7 | 0.4 / 0.7 / 0.8 | 0.3 / 0.6 / 0.7 | 0.4 / 0.7 / 0.8 |
| Compile | 24 / 28 / 60 | 24 / 25 / 28 | 24 / 26 / 29 | 24 / 26 / 60 |
| Hash, draw and compare | 5.2 / 5.6 / 14 | 4.9 / 5.9 / 10 | 4.2 / 4.6 / 4.8 | 4.9 / 5.7 / 14 |
| Other Rust | 6.4 / 9.9 / 25 | 6.8 / 7.0 / 7.7 | 6.7 / 7.0 / 7.5 | 6.7 / 7.1 / 25 |
| Strips, patching and copying | 0.1 / 0.1 / 0.9 | 0.1 / 0.1 / 0.6 | 0.1 / 0.1 / 0.3 | 0.1 / 0.1 / 0.9 |
| Back to the UI thread | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.2 |
| Upload and draw, to presented | 1.6 / 1.9 / 2.3 | 1.6 / 1.9 / 2.6 | 1.6 / 1.8 / 2.0 | 1.6 / 1.9 / 2.6 |
| Wait for the screen | 2.3 / 13 / 14 | 2.1 / 14 / 15 | 2.7 / 10 / 14 | 2.4 / 14 / 15 |
| Changed strips, KB | 198 / 397 / 2978 | 198 / 397 / 1786 | 198 / 397 / 397 | 198 / 397 / 2978 |

##### Burst of 10 letters a second

| Stage | first page (1) | middle page (15) | last page (31) | All 180 |
|---|---|---|---|---|
| **Total** | 47 / 53 / 60 | 47 / 52 / 54 | 45 / 51 / 52 | 46 / 52 / 60 |
| Waiting for an earlier compile | 0.4 / 0.4 / 0.5 | 0.5 / 0.5 / 0.6 | 0.4 / 0.4 / 0.5 | 0.4 / 0.5 / 0.6 |
| Compile | 25 / 25 / 33 | 24 / 25 / 27 | 24 / 25 / 27 | 24 / 25 / 33 |
| Hash, draw and compare | 5.4 / 5.7 / 14 | 4.9 / 5.9 / 6.0 | 4.3 / 4.5 / 4.6 | 4.9 / 5.6 / 14 |
| Other Rust | 6.6 / 6.8 / 7.7 | 6.9 / 7.2 / 7.5 | 6.7 / 7.0 / 7.2 | 6.8 / 7.1 / 7.7 |
| Strips, patching and copying | 0.1 / 0.1 / 0.9 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.9 |
| Back to the UI thread | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.3 | 0.1 / 0.1 / 0.1 | 0.1 / 0.1 / 0.3 |
| Upload and draw, to presented | 1.7 / 2.1 / 2.5 | 1.6 / 1.8 / 1.9 | 1.7 / 1.9 / 2.6 | 1.6 / 1.9 / 2.6 |
| Wait for the screen | 7.7 / 14 / 14 | 8.2 / 13 / 14 | 7.5 / 13 / 14 | 7.7 / 14 / 14 |
| Changed strips, KB | 198 / 397 / 2779 | 198 / 397 / 397 | 397 / 397 / 397 | 198 / 397 / 2779 |

- Cross check, 45 letters on the last page, key press to changed pixels read from the screen: 41 / 54 / 54
- Samples with a page in view left without a picture: 0
- Strips held for the pages in view against whole pictures: page 30: 0 bytes of 3563472 differ, page 31: 0 bytes of 3563472 differ

#### At 2 pixels per point

All times are milliseconds, median / 95th percentile / maximum.

##### Single letters

| Stage | first page (1) | middle page (15) | last page (31) | All 720 |
|---|---|---|---|---|
| **Total** | 53 / 54 / 93 | 53 / 54 / 54 | 53 / 54 / 54 | 53 / 54 / 93 |
| Waiting for an earlier compile | 0.6 / 0.7 / 0.8 | 0.5 / 0.7 / 1.0 | 0.4 / 0.5 / 0.7 | 0.4 / 0.7 / 1.0 |
| Compile | 24 / 27 / 60 | 24 / 26 / 30 | 24 / 26 / 27 | 24 / 26 / 60 |
| Hash, draw and compare | 7.0 / 7.5 / 18 | 6.7 / 8.0 / 14 | 5.8 / 6.1 / 6.5 | 6.7 / 7.6 / 18 |
| Other Rust | 7.0 / 13 / 27 | 7.2 / 7.6 / 8.2 | 7.0 / 7.3 / 7.7 | 7.1 / 7.6 / 27 |
| Strips, patching and copying | 0.2 / 0.3 / 2.1 | 0.2 / 0.3 / 1.2 | 0.2 / 0.2 / 0.4 | 0.2 / 0.3 / 2.1 |
| Back to the UI thread | 0.1 / 0.3 / 0.5 | 0.1 / 0.2 / 0.3 | 0.1 / 0.1 / 0.2 | 0.1 / 0.2 / 0.5 |
| Upload and draw, to presented | 1.6 / 1.9 / 3.4 | 1.6 / 1.9 / 3.0 | 1.6 / 1.8 / 2.2 | 1.6 / 1.9 / 3.4 |
| Wait for the screen | 12 / 13 / 15 | 12 / 13 / 14 | 14 / 14 / 15 | 13 / 14 / 15 |
| Changed strips, KB | 298 / 596 / 6550 | 298 / 893 / 3573 | 596 / 596 / 596 | 298 / 596 / 6550 |

##### Burst of 10 letters a second

| Stage | first page (1) | middle page (15) | last page (31) | All 180 |
|---|---|---|---|---|
| **Total** | 49 / 55 / 73 | 51 / 57 / 60 | 48 / 54 / 55 | 50 / 56 / 73 |
| Waiting for an earlier compile | 0.4 / 0.5 / 0.7 | 0.5 / 0.6 / 0.6 | 0.4 / 0.5 / 0.5 | 0.4 / 0.5 / 0.7 |
| Compile | 25 / 26 / 33 | 26 / 27 / 29 | 25 / 26 / 28 | 25 / 26 / 33 |
| Hash, draw and compare | 7.1 / 7.4 / 18 | 7.0 / 8.1 / 8.6 | 6.0 / 6.3 / 6.4 | 6.8 / 7.4 / 18 |
| Other Rust | 6.9 / 7.3 / 7.9 | 7.3 / 7.6 / 8.0 | 7.1 / 7.3 / 7.6 | 7.1 / 7.5 / 8.0 |
| Strips, patching and copying | 0.1 / 0.2 / 2.1 | 0.2 / 0.3 / 0.3 | 0.2 / 0.2 / 0.4 | 0.2 / 0.3 / 2.1 |
| Back to the UI thread | 0.1 / 0.1 / 0.4 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.4 |
| Upload and draw, to presented | 1.7 / 2.1 / 2.9 | 1.6 / 1.9 / 1.9 | 1.6 / 1.8 / 2.0 | 1.6 / 1.9 / 2.9 |
| Wait for the screen | 7.8 / 14 / 15 | 8.0 / 14 / 14 | 6.9 / 14 / 14 | 7.7 / 14 / 15 |
| Changed strips, KB | 298 / 596 / 6253 | 298 / 893 / 893 | 596 / 596 / 596 | 298 / 596 / 6253 |

- Cross check, 45 letters on the last page, key press to changed pixels read from the screen: 54 / 54 / 54
- Samples with a page in view left without a picture: 0
- Strips held for the pages in view against whole pictures: page 30: 0 bytes of 8022576 differ, page 31: 0 bytes of 8022576 differ

The changed strips are whole strips, so they are larger than the changed rectangles of Task 2a (15
to 33 KB in the median). Upload and draw still takes under 2 ms. The maximum of a few thousand KB is
a whole page or two sent again.

### The other runs

Totals for all places, median / p95 / max. Runs 1 and 2 were made before a change of formatting and
of one line of `Cargo.toml` that concerns tests only.

| Run | Single, 1.33 | Single, 2 | Burst, 1.33 | Burst, 2 | Cross check, 1.33 | Cross check, 2 |
|---|---|---|---|---|---|---|
| 1 | 40 / 53 / 94 | 53 / 54 / 107 | 45 / 52 / 60 | 49 / 55 / 73 | 40 / 53 / 54 | 54 / 54 / 54 |
| 2 | 40 / 53 / 94 | 53 / 54 / 106 | 46 / 52 / 60 | 49 / 56 / 73 | 41 / 53 / 54 | 54 / 54 / 54 |
| 3 | 40 / 53 / 94 | 53 / 54 / 93 | 46 / 52 / 60 | 50 / 56 / 73 | 41 / 54 / 54 | 54 / 54 / 54 |

In all three runs the strips held for the pages in view at the end matched whole pictures from
`page_pixels` with no byte different, and no sample left a page in view without a picture.

### Real keys (`--keys`)

`SendInput` to the prototype's own window, with the Polish programmer's layout: the phrase with
AltGr, then the same letters with the dead key `~`. It stops before a key when the window is not in
front.

```
layout 04150415
expected: zażółć gęślą jaźń zażółć gęślą jaźń
arrived:  zażółć gęślą jaźń zażółć gęślą jaźń
the document is as expected: AltGr and dead key letters arrived
```

### For a person to try (criterion 3)

Start the prototype with `cargo run --release --locked` in `spikes/slint-gate/`, and click at the end
of a paragraph on the page. Nothing is saved.

| Row | Do | Pass when | Result |
|---|---|---|---|
| Emoji panel | Win + full stop, pick an emoji | It arrives in the text, and the panel opens at the caret | open |
| Japanese composition | Add the Japanese input method in the Windows language settings, switch to Hiragana, type `nihongo`, press Space, then Enter | The composition shows at the caret, the chosen word arrives in the text | open |
| Candidate window | During that composition, on a short and on a long paragraph | The candidate window opens at the caret | open |
| AltGr and dead key by hand | Type `zażółć gęślą jaźń`, and `~` then `z` | The letters arrive (`--keys` already sent them as key presses) | open |

Known limits of the prototype, not to be counted as failures: the caret is not drawn on an empty
line or other place with no letter (task 5), the arrow keys left and right stay within one line, and
there is no selection or undo on the page.

### Not measured

- The time from the finger to the key event, and from the composed desktop to the light of the
  screen.
- The emoji panel, any input method, the place of the candidate window, and Narrator.
- Another display scaling than 100%, another machine, a laptop, and a busy machine. Task 2a missed
  its limit under load.
- Scrolling, resizing, opening, memory and program size (task 4), and the source editor (task 3).
