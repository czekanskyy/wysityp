# Gate of spec 0028

This file holds the reports of the gate. So far it has the part about the page (task 2). The source
editor (task 3) and the window, size, memory, start and CI (task 4) are added by those tasks, and
task 4 writes the verdict.

## The page (task 2)

**The page part of D1 holds on this machine.** The Slint prototype and the page of the Tauri app
were measured in one session on the same note. In every run but the disturbed last one, single letters took a
**median of 40 to 53 ms** and a **95th percentile of 53 to 54 ms** in Slint, against **66 / 66 ms**
in the Tauri page. That is 13 to 26 ms less in the median.

Single letters flatter the difference: each key goes out right after the previous picture is on
screen, in both apps, so both are locked to the refresh of the screen and the totals gather on whole
frames. The two measures closer to a real key show a smaller gain:

- **Burst** of 10 letters a second: Slint is 3 to 6 ms faster in the median and 14 to 18 ms in the
  95th percentile.
- **Outside probe**, real key presses at uneven gaps: Slint is 7 to 21 ms faster in the median. The
  95th percentile is 18 to 25 ms better in three of four comparisons and 14 ms worse in the fourth,
  during which a compiler of another project was running.

The session was not calm (see "Machine and method"). One Slint run with other programs taking the
foreground reached a 95th percentile of 70 ms at 1.33 and 86 ms at 2, above the limit of 66 ms. All
runs are listed below.

The Rust stages cost about the same in both apps this time (36 to 40 ms together). The gain is after
Rust: transfer to the page, canvas and second animation frame (26 to 30 ms in the medians) became
handover, upload, draw and `DwmFlush` (5 to 6 ms at 1.33 and 15 ms at 2). The outside probe reads
both apps by one rule and agrees, so the `DwmFlush` rule does not flatter Slint.

### Stages of both apps

Median / 95th percentile in milliseconds. 1.33 and 2 are pixels per point. **A** and **B** are two
rounds of Tauri, then Slint, made between 11:15 and 11:44 with the same builds. They are the rounds
with the fewest disturbances. A cell is empty where that app has no such stage.

#### Single letters, 720 per cell

| Stage | 1.33: Tauri A | 1.33: Slint A | 1.33: Tauri B | 1.33: Slint B | 2: Tauri A | 2: Slint A | 2: Tauri B | 2: Slint B |
|---|---|---|---|---|---|---|---|---|
| **Total** | 66 / 66 | 52 / 54 | 66 / 66 | 40 / 53 | 66 / 66 | 53 / 54 | 66 / 66 | 53 / 54 |
| Waiting for an earlier compile | 0.1 / 0.5 | 0.4 / 0.7 | 0.1 / 0.5 | 0.4 / 0.7 | 0.1 / 0.5 | 0.5 / 0.7 | 0.1 / 0.5 | 0.4 / 0.7 |
| Compile | 25 / 31 | 25 / 33 | 25 / 30 | 24 / 27 | 26 / 33 | 24 / 28 | 25 / 29 | 24 / 27 |
| Hash, draw and compare | 4.8 / 6.4 | 5.0 / 6.4 | 4.8 / 5.9 | 4.7 / 5.7 | 7.1 / 9.4 | 6.6 / 7.6 | 6.8 / 8.0 | 6.6 / 7.7 |
| Other Rust | 5.9 / 7.5 | 6.7 / 9.2 | 5.8 / 7.1 | 6.7 / 7.4 | 6.3 / 7.8 | 7.0 / 8.0 | 6.3 / 7.3 | 7.0 / 7.7 |
| Tauri: transfer to the page | 5.5 / 6.9 |  | 5.6 / 6.6 |  | 5.8 / 8.3 |  | 5.6 / 7.2 |  |
| Slint: strips, patching and copying |  | 0.1 / 0.1 |  | 0.1 / 0.1 |  | 0.1 / 0.2 |  | 0.1 / 0.2 |
| Slint: back to the UI thread |  | 0.1 / 0.1 |  | 0.1 / 0.1 |  | 0.1 / 0.2 |  | 0.1 / 0.2 |
| Canvas draw, or upload and draw | 0.4 / 0.6 | 1.8 / 2.2 | 0.4 / 0.6 | 1.7 / 1.9 | 0.4 / 0.6 | 1.8 / 2.1 | 0.5 / 0.6 | 1.7 / 2.1 |
| Second frame, or `DwmFlush` | 23 / 26 | 3.8 / 14 | 24 / 26 | 2.7 / 14 | 20 / 23 | 13 / 14 | 22 / 24 | 13 / 14 |
| Pixels or strips sent, KB | 15 / 80 | 198 / 397 | 15 / 80 | 198 / 397 | 33 / 181 | 298 / 596 | 33 / 181 | 298 / 596 |
| Total, maximum | 106 | 93 | 106 | 93 | 133 | 93 | 132 | 107 |
| Total, first page | 66 / 66 | 53 / 55 | 66 / 66 | 40 / 54 | 66 / 66 | 53 / 54 | 66 / 66 | 53 / 54 |
| Total, middle page | 66 / 66 | 53 / 66 | 66 / 66 | 40 / 54 | 66 / 66 | 53 / 54 | 66 / 66 | 53 / 54 |
| Total, last page | 66 / 66 | 40 / 54 | 66 / 66 | 40 / 41 | 66 / 66 | 53 / 54 | 66 / 66 | 53 / 54 |

#### Burst of 10 letters a second, 180 per cell

| Stage | 1.33: Tauri A | 1.33: Slint A | 1.33: Tauri B | 1.33: Slint B | 2: Tauri A | 2: Slint A | 2: Tauri B | 2: Slint B |
|---|---|---|---|---|---|---|---|---|
| **Total** | 50 / 69 | 47 / 55 | 50 / 68 | 46 / 52 | 56 / 76 | 50 / 58 | 52 / 70 | 49 / 55 |
| Waiting for an earlier compile | 0.1 / 0.6 | 0.4 / 0.6 | 0.1 / 0.6 | 0.4 / 0.6 | 0.1 / 0.6 | 0.4 / 0.5 | 0.1 / 0.6 | 0.4 / 0.6 |
| Compile | 24 / 28 | 25 / 32 | 24 / 29 | 24 / 26 | 26 / 32 | 25 / 28 | 25 / 27 | 25 / 27 |
| Hash, draw and compare | 4.9 / 5.8 | 4.8 / 6.2 | 5.0 / 6.3 | 4.7 / 5.4 | 7.3 / 9.6 | 6.9 / 7.8 | 6.9 / 8.4 | 6.7 / 7.6 |
| Other Rust | 5.9 / 6.6 | 6.8 / 7.7 | 5.9 / 6.8 | 6.7 / 7.2 | 6.3 / 7.5 | 7.1 / 7.8 | 6.2 / 6.8 | 7.1 / 7.5 |
| Tauri: transfer to the page | 5.4 / 6.8 |  | 5.4 / 6.2 |  | 5.7 / 8.6 |  | 5.5 / 7.1 |  |
| Slint: strips, patching and copying |  | 0.1 / 0.1 |  | 0.1 / 0.1 |  | 0.1 / 0.2 |  | 0.1 / 0.2 |
| Slint: back to the UI thread |  | 0.1 / 0.1 |  | 0.1 / 0.1 |  | 0.1 / 0.1 |  | 0.1 / 0.1 |
| Canvas draw, or upload and draw | 0.2 / 0.4 | 1.7 / 2.1 | 0.3 / 0.5 | 1.7 / 2.0 | 0.3 / 0.5 | 1.7 / 1.9 | 0.3 / 0.5 | 1.7 / 1.9 |
| Second frame, or `DwmFlush` | 9.1 / 24 | 7.0 / 14 | 8.5 / 23 | 7.7 / 14 | 8.9 / 25 | 7.4 / 14 | 7.6 / 25 | 8.1 / 14 |
| Pixels or strips sent, KB | 14 / 80 | 198 / 397 | 14 / 80 | 198 / 397 | 31 / 177 | 298 / 596 | 31 / 177 | 298 / 596 |
| Total, maximum | 86 | 73 | 75 | 60 | 116 | 73 | 115 | 74 |
| Total, first page | 50 / 68 | 49 / 66 | 51 / 70 | 45 / 52 | 52 / 70 | 50 / 55 | 51 / 69 | 50 / 56 |
| Total, middle page | 52 / 70 | 47 / 52 | 51 / 62 | 47 / 52 | 60 / 76 | 53 / 60 | 55 / 71 | 50 / 56 |
| Total, last page | 50 / 68 | 46 / 52 | 49 / 54 | 45 / 51 | 58 / 77 | 48 / 53 | 51 / 68 | 48 / 54 |

The stages are medians of their own, so they do not add up exactly to the total. Other Rust is about
1 ms higher in the prototype, which also walks the frame to place its caret.

### Outside probe

`slint-gate --probe "<window title>"` finds a window by its exact title and sends 100 plain letters
to it with `SendInput`, checking before each that it is in front and that its client area has stayed
the same for a moment. Each letter is timed from the send to the first changed pixel of the client
area (1280 x 820), read from the screen. One read takes about 12.7 ms, which is also the resolution.
The caret was at the same place of the same note in both apps, and a space, not timed, went out
after every fifth letter. Median / 95th percentile / maximum in milliseconds.

| Round | Tauri, 1.33 | Slint, 1.33 | Tauri, 2 | Slint, 2 |
|---|---|---|---|---|
| **A** | 80 / 96 / 110 | 59 / 72 / 81 | 82 / 94 / 135 | 63 / 75 / 85 |
| **B** (Slint at 2 with a compiler running) | 68 / 89 / 107 | 61 / 71 / 82 | 80 / 88 / 134 | 70 / 102 / 130 |
| First of the session (compiler running in the Tauri probes) | 84 / 108 / 317 | 65 / 84 / 125 | 81 / 97 / 146 | 68 / 84 / 103 |
| After B | 78 / 90 / 97 | 61 / 71 / 105 | 81 / 90 / 149 | 64 / 76 / 93 |
| Last, Tauri only | 78 / 88 / 108 | | 79 / 90 / 135 | |

The Tauri figure of B at 1.33, a median of 68 ms, is lower than in the other four rounds.

### All benchmark runs

Totals for all places, median / 95th percentile in milliseconds, in the order they ran.

| Run | Single, 1.33 | Burst, 1.33 | Single, 2 | Burst, 2 | Note |
|---|---|---|---|---|---|
| Tauri 1 | 66 / 66 | 54 / 74 | 66 / 66 | 62 / 81 | compiler running |
| Slint 1 | 40 / 54 | 48 / 56 | 53 / 54 | 52 / 65 | |
| Tauri 2 | 66 / 66 | 50 / 69 | 66 / 66 | 56 / 76 | A |
| Slint 2 | 52 / 54 | 47 / 55 | 53 / 54 | 50 / 58 | A |
| Tauri 3 | 66 / 66 | 50 / 68 | 66 / 66 | 52 / 70 | B |
| Slint 3 | 40 / 53 | 46 / 52 | 53 / 54 | 49 / 55 | B |
| Tauri 4 | 66 / 66 | 51 / 75 | 66 / 66 | 54 / 76 | compiler running, one stall of 1187 ms |
| Slint 4 | 40 / 54 | 47 / 53 | 53 / 54 | 50 / 57 | not in front at 1766 checks |
| Tauri 5 | 66 / 66 | 49 / 64 | 66 / 66 | 52 / 69 | another window in front |
| Slint 5 | 50 / 70 | 50 / 75 | 53 / 86 | 54 / 80 | disturbed: another program starting and building, not in front at 124 checks |

One further Slint try during run 5 was not in front at 1887 checks and gave 52 / 71 for single
letters and 51 / 127 for the burst at 1.33.

### Machine and method

- AMD Ryzen 5 3600, 16 GB, AMD Radeon RX 9060 XT, Windows 11 Pro 10.0.26300, a 2560 x 1440 screen
  at 75 Hz (13.3 ms a frame) at 100% scaling.
- **The person was at the computer**, and another project was building and opening its own window
  at times. The processor load was sampled during the runs. In A it had a median of 17 to 48% over
  the runs and probes, with peaks up to 79%, and a compiler showed in 2 samples of the Slint
  benchmark. In B it had a median of 17 to 38%, and 76% in the Slint probe at 2, where a compiler
  showed in 5 samples. The pages of both apps reported focus and no hidden time in A and B, but at
  the launch of the Tauri app in B the driver saw another window in front.
- Fixture `src-tauri/fixtures/heavy-30-pages.typ`, 31 pages, default PDF settings, its line breaks
  turned to LF. Both windows 1280 x 820, scale factor 1.
- **The Slint prototype** is `spikes/slint-gate/`: Slint 1.19.1, `winit` and Skia, `AutoVsync`,
  Typst 0.15.1 with the memoized `typst-library`, `lto`, `panic = "unwind"`. The engine files of
  `src-tauri/src/` are included unchanged, only packages are off.
- **The Tauri app** is the page prototype of spec 0027 (`PagePrototype.svelte`, CodeMirror and a
  canvas in WebView2), release Rust, identifier `app.wysityp.prototype`, one empty draft in its own
  drafts folder. Unlike Task 2a it ran as a built page, not from the Vite dev server with Svelte in
  development mode. Two temporary edits, not committed, made that possible: the condition at
  `src/main.ts:32` lost its `import.meta.env.DEV`, and the density was read from `localStorage` to
  get 2 pixels per point.
- The benchmark method of Task 2a in both: three places (first, middle, last page), 11 warm up
  characters, 240 characters of `zażółć gęślą jaźń ` one at a time, then a burst of 60 at 10 a
  second.
- **Key press** in Slint is just before the letter is dispatched to the window as a Slint key event.
  In the Tauri app it is the insert into CodeMirror. The probe is the only measure that includes the
  way through Windows.
- **On screen** in Slint is the first return of `DwmFlush` that began after the draw with the new
  strips had returned. In the Tauri app it is the second animation frame after `putImageData`.
  Neither includes the scan out to the screen.
- A sheet in Slint is a column of strips of 64 pixel rows, and only the strips a changed rectangle
  touches are uploaded again. The maximum of the strips sent, 2978 KB at 1.33 and 6550 KB at 2, is
  one changed rectangle over most of a page (a whole page is 3480 and 7834 KB).
- Cross check of the prototype, 45 letters on the last page with the caret hidden, key press to
  changed pixels read from the screen, median / p95 / max: A 54 / 54 / 54 at 1.33 and 54 / 54 / 55
  at 2, B 41 / 54 / 54 and 54 / 54 / 54.
- In A and B no sample left a page in view without a picture, and the strips held at the end matched
  whole pictures from `page_pixels` with no byte different.

```sh
cd spikes/slint-gate
cargo build --release --locked
./target/release/slint-gate --bench --out bench.md
./target/release/slint-gate --keys
./target/release/slint-gate --probe "WYSITyp Slint page prototype"

# From the root, the Tauri side, with the two temporary edits. The config file
# sets the identifier to app.wysityp.prototype. "=bench" types by itself, "=1" is for the probe.
VITE_PAGE_PROTOTYPE=bench bun run tauri build --no-bundle --config <config.json>
```

The Tauri commands, the draft it needs and how its results are read over the WebView2 debugging port
are in [spec 0027](../0027-typeset-page-editing-latency.md). For the probe, click at the same place
in the note in both apps first (`slint-gate --density 2` starts the prototype at 2).

### Task 2a, for reference only

Spec 0027 measured the Tauri page on another day
([Task 2a](../0027-typeset-page-editing-latency.md#task-2a-bitmap-pages-in-the-app-window-criterion-53)):
single letters 66 / 66 ms at both densities, burst 63 / 79 at 1.33 and 71 / 80 at 2. The same page
was faster in this session in the burst (table above), so those numbers are not compared with the
prototype's.

### What the prototype needs from Slint's unstable feature

The prototype uses `unstable-winit-030`, and the plan of spec 0028 forbids unstable features in the
app. It needs it for three things:

- **Text being composed** (`Ime` events), to show it at the caret.
- **Redraw timing** (`RedrawRequested`), to know which frame carried the new strips. Only the
  measurement needs this.
- **The window handle**, for the Win32 calls of the measurement and of `--keys`.

The app will need another way to the composed text, or an exception to the rule.

### Real keys (`--keys`)

`SendInput` to the prototype's own window, with the Polish programmer's layout: the phrase with
AltGr, then the same letters with the dead key `~`. The events of one character go out in one call,
right after the check that the window is in front.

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

Known limits of the prototype, not to be counted as failures:

- The caret is not drawn on an empty line or other place with no letter (task 5).
- The arrow keys left and right stay within one line, and there is no selection or undo on the page.
- Pasted line breaks become spaces, because the proxy that takes the typing is a single line.

### For the later tasks

- `skia-bindings` downloads a prebuilt Skia archive from GitHub at build time with no hash check, so
  `Cargo.lock` does not cover it. Before a release build (task 24), pin the SHA-256 of the archive
  and point `SKIA_BINARIES_URL` at the checked copy.

### Not measured

- The time from the finger to the key event, and from the composed desktop to the light of the
  screen.
- The emoji panel, any input method, the place of the candidate window, and Narrator.
- Another display scaling than 100%, another machine, a laptop, and a calm machine for the whole
  session.
- Scrolling, resizing, opening, memory and program size (task 4), and the source editor (task 3).
