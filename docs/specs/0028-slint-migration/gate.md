# Gate of spec 0028

This file holds the reports of the gate. So far it has the parts about the page (task 2) and
the source editor (task 3). Task 4 adds the window, size, memory, start and CI, and writes the
verdict.

## The page (task 2)

**For single letters the page part of D1 holds on this machine in the median of all 21 full runs of
task 2, and in the 95th percentile of 12 of them. One of the 12, check 14, is on the line: its 66 ms
is a rounded figure, as are Tauri's. Of the other nine, one had a fault of the benchmark, and what
slowed the rest is open. Three later runs, made with task 3, are under
[The page again](#the-page-again). One of them, under load, is over 66 ms in the median too, with 93 /
108 ms at 2 pixels per point.** The Slint prototype and the page of the Tauri app were measured in one
session on the same note. Where rounds **A** and **B** are named below, they are two rounds
of Tauri, then Slint. They were chosen after the runs, when their numbers were known, by the load
samples and the driver log: the two rounds with the fewest compiler samples and the fewest signs of
another window in front.

**Single letters.** In Slint runs 1 to 4 the median was **40 to 53 ms** and the 95th percentile
**53 to 54 ms**, at 1.33 and 2 pixels per point. The Tauri page took **66 / 66 ms** in every run.
In A and B that is 13 to 26 ms less in the median. Single letters are locked to the refresh of the
screen: each key goes out right after the previous picture is on screen, in both apps, so the totals
gather on whole frames. Burst and probe are closer to a real key.

**Burst of 10 letters a second.** In A and B, Slint was 3 to 6 ms faster in the median and 14 to
18 ms in the 95th percentile. That does not hold everywhere: in the pair of runs 5, Slint was slower
in all four burst figures (50 / 75 against 49 / 64 at 1.33, 54 / 80 against 52 / 69 at 2). The worst
burst figures are Slint's: a 95th percentile of **127 ms** at 1.33 in two runs, the further try and
check 8. The worst of Tauri's five runs is 81 ms. Taken over all runs, the 95th percentile of the
burst was above 66 ms in 9 of 42 figures of Slint, in 6 of its 21 runs, and in 9 of 10 of Tauri.

**Outside probe**, real key presses at uneven gaps, eight comparisons: Slint was 7 to 21 ms faster
in the median. Its 95th percentile was 13 to 24 ms better in seven and 14 ms worse in one. A compiler
of another project was running in the one Slint lost, and also during the Tauri side of two of the
seven it won.

**Over the limit of 66 ms.** Nine full Slint runs passed it in the 95th percentile of single
letters: run 5 (70 at 1.33, 86 at 2), one further try (71 at 1.33), and checks 1, 2, 4, 8, 12, 13 and 16
of the later code (67 to 81, see "All benchmark runs"). A fault of the benchmark explains check 4. A
letter takes whole frames of the screen: 54 ms is four of them, and 66 or 67 is five, which is what
the Tauri page takes. So 67 is a letter that missed the fourth frame. The Tauri page stayed at
66 / 66 in its own disturbed runs 1, 4 and 5, which were not made at the same moments as Slint's. So
the tail of Slint under load may be worse than Tauri's. This is open: **task 4 has to measure both
apps under the same load, and once on a calm machine, before its verdict.**

What caused the slow runs is not known. Another window in front does not explain it: Slint run 4 was
not in front at 1766 checks and still gave 40 / 54, and check 12 was in front throughout and gave 53
/ 67. A compiler ran during the further try (4 of 21 load samples) and before and after check 16, and
is a likely part of it there. No compiler showed in any of the 23 samples of run 5, with a median
load of 37% and a maximum of 68%, nor before or after checks 12 and 13. In these two the engine itself was slower: the compile
had a 95th percentile of 37 and 38 ms at 1.33 and of 33 and 35 ms at 2, against 30 and 30 in check
9, and the stages after Rust cost about the same. So the margin to the fourth frame looks like a few
milliseconds of compile time.

In A and B the Rust stages cost about the same in both apps (36 to 40 ms together). The gain is
after Rust: transfer to the page, canvas and second animation frame (26 to 30 ms in the medians)
became handover, upload, draw and `DwmFlush` (5 to 6 ms at 1.33 and 15 ms at 2). These are sums of
the medians of the stages. The totals gain about as much, except in A at 1.33: 14 ms there, because
many letters waited for one more frame.

### Stages of both apps

Median / 95th percentile in milliseconds. 1.33 and 2 are pixels per point. **A** and **B** are two
rounds of Tauri, then Slint, made between 11:15 and 11:44 with the same builds. A cell is empty where that app has no such stage.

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

`slint-gate --probe <process id>` takes the one window of that process that a person can switch to,
refuses none or more than one and any program that is not one of the two prototypes, and sends 100
plain letters to it with `SendInput`. Before each it checks that this window is in front and still
belongs to the process, that no Shift, Ctrl, Alt or Windows key is held, and that the client area
has stayed the same for a moment. (The runs in the table below found the window by its title, which
the real app shares with its prototype. They sent and timed the letters in the same way.) Each
letter is timed from the send to the first changed pixel of the client area (1280 x 820), read from
the screen. One read takes about 12.7 ms, which is also the resolution. The caret was at the same
place of the same note in both apps, and a space, not timed, went out after every fifth letter.
Median / 95th percentile / maximum in milliseconds.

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
| Slint 5 | 50 / 70 | 50 / 75 | 53 / 86 | 54 / 80 | other programs in front at times (124 checks), no compiler sampled |

Run 5 was the fourth try of that hour. The third gave 52 / 71 for single letters and 51 / 127 for
the burst at 1.33, and 53 / 56 and 51 / 63 at 2, with a compiler in 4 of 21 load samples and another
window in front in 20 of them (1887 checks). The output of the first two tries was overwritten
unread: the first ran with a compiler and the processor at 100%, the second with a compiler in 5
samples and another window in front.

#### Checks of the later code

After these sessions, commits changed how the probe finds its window and puts it back, the checks
before a key and before a screen read, which programs the probe takes, and where the proxy sits
while the caret is near the lower edge or out of view (a fault seen in a live window). The numbers in
the tables stay from their session. The benchmark was run again on the later code, to see that it
still works. Checks 5 to 16 are all the full runs made after the fault below was fixed and before this
text, without those that ended at the start because the window could not come to the front. Runs
after this text are in the proof of pull request 27.

| Check | Single, 1.33 | Burst, 1.33 | Single, 2 | Burst, 2 | Note |
|---|---|---|---|---|---|
| 1 | 53 / 54 | 50 / 58 | 53 / 67 | 54 / 62 | compiler of another project running at its start |
| 2 | 53 / 67 | 51 / 70 | 53 / 81 | 53 / 74 | not in front at 1304 checks, focus lost 5 times |
| 3 | 40 / 53 | 45 / 52 | 53 / 54 | 49 / 55 | no compiler before or after, in front throughout |
| 4 | 53 / 80 | 47 / 54 | 53 / 54 | 52 / 65 | the fault below, not in front at 103 checks |
| 5 | | | | | stopped, see below |
| 6 | 40 / 54 | 47 / 57 | 53 / 54 | 49 / 57 | not in front at 1922 checks |
| 7 | 40 / 53 | 45 / 52 | 53 / 54 | 48 / 54 | not in front at 1917 checks |
| 8 | 53 / 67 | 49 / 127 | 53 / 68 | 54 / 70 | not in front at 1842 checks |
| 9 | 40 / 54 | 47 / 54 | 53 / 54 | 50 / 56 | in front throughout |
| 10 | 40 / 54 | 48 / 60 | 53 / 54 | 54 / 60 | in front throughout |
| 11 | 53 / 54 | 49 / 56 | 53 / 54 | 50 / 56 | in front throughout |
| 12 | 53 / 67 | 52 / 65 | 53 / 67 | 55 / 67 | in front throughout, the engine slower (see the summary) |
| 13 | 53 / 67 | 50 / 64 | 53 / 67 | 54 / 68 | not in front at 1956 checks, the engine slower |
| 14, code of `607a772` | 53 / 66 | 48 / 56 | 53 / 54 | 52 / 59 | in front throughout, a compiler running before it |
| 15, code of `607a772` | 40 / 54 | 48 / 55 | 53 / 54 | 49 / 58 | in front throughout |
| 16, code of `350d27c` | 53 / 54 | 50 / 58 | 53 / 67 | 55 / 66 | in front throughout, a compiler of another project before and after it |

No compiler showed before or after checks 3 to 5, 8 to 13 and 15. Nobody looked at 6 and 7.

**A fault of the benchmark, now fixed.** It counted pictures, not its own letters. One key of the
person at the computer that landed in the window put it a letter ahead until the next place, so
every letter was sent while the one before was still compiling. That made Slint look slower. Check 4
shows it: "Waiting for an earlier compile" had a 95th percentile of 33 ms on the first page, where
single letters should not wait at all. One letter posted to the window during a run gave 92 / 121 on
the first page before the fix, and 40 / 53 after it. Now a letter waits for its own picture, and the
report counts the keys of others. In the other runs that were kept from before the fix this stage
has a 95th percentile of at most 1.7 ms at every place, so the fault does not explain the other slow
runs.

**One stop, not explained.** Check 5 ended with "no picture came to the screen": soon after the first
page began no picture was reported for 30 seconds. The person was using the computer. It did not
come back in the eleven runs after it. Minimising or closing the window during a run ends in another
way. The message now says what the run was waiting for. Task 4 should watch for it.

Two probes of the prototype on the later code, at 1.33, gave 62 / 72 / 84 and, on the code of
`607a772`, 63 / 73 / 117.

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
- **Key press** in Slint is just before the letter is dispatched to the window as a Slint key event, on
  the UI thread. A wait for a busy UI thread before that was missing in all runs of this part. Task 3
  moved the start before it (commit `922057f`). In the source editor the wait was 0.1 to 0.2 ms in the
  median.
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
  at 2, B 41 / 54 / 54 and 54 / 54 / 54. The medians of three of the four agree with the
  `DwmFlush` clock on that page. In A at 1.33 the clock gives a median of 40, one frame less than the
  screen, and in B at 1.33 a 95th percentile of 41 where the screen gives 54. So a figure of the
  clock may be one frame optimistic in some runs. On this page the screen never went past 55 in A
  and B, which is under 66. The first and the middle page were not cross checked, so task 4 should
  do that before it trusts a 95th percentile of 54 there.
- In A and B no sample left a page in view without a picture, and the strips held at the end matched
  whole pictures from `page_pixels` with no byte different.

```sh
cd spikes/slint-gate
cargo build --release --locked
./target/release/slint-gate --bench --out bench.md
./target/release/slint-gate --keys
./target/release/slint-gate --probe <process id>   # of a running slint-gate or of the Tauri app

# From the root, the Tauri side, with the two temporary edits. The config file
# sets the identifier to app.wysityp.prototype. "=bench" types by itself, "=1" is for the probe.
VITE_PAGE_PROTOTYPE=bench bun run tauri build --no-bundle --config <config.json>
```

The Tauri commands, the draft it needs and how its results are read over the WebView2 debugging port
are in [spec 0027](../0027-typeset-page-editing-latency.md). For the probe, click at the same place
in the note in both apps first (`slint-gate --density 2` starts the prototype at 2). Take the
process id from the start itself, `(Start-Process <program> -PassThru).Id` in PowerShell. The real
app is built to the same path as its prototype. The probe tells them apart by the identifier
`app.wysityp.prototype`, which Tauri writes into the program, so build the prototype with that
config.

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
- While the text does not compile, the caret after a move is looked up in the last good page with
  an offset of the newer text, and can be drawn in the wrong place.

### For the later tasks

- `skia-bindings` downloads a prebuilt Skia archive from GitHub at build time with no hash check, so
  `Cargo.lock` does not cover it. Before a release build (task 24), pin the SHA-256 of the archive
  and point `SKIA_BINARIES_URL` at the checked copy.
- A click waits for a running compile in the prototype, because it goes through the engine thread,
  so a letter typed at once after it lands at the old caret. The engine's `page_hit` has its own
  lock and needs no wait: task 14 should answer clicks beside the compile and put the input that
  follows after them.
- Slint scrolls a focused input, and its moved cursor, into view. A proxy left at a caret outside
  the window moves the page on the next click, so the app has to hold it inside the window.
- A run stopped when the window was sent into its system menu, as Alt pressed alone does, and was
  ended by hand after some minutes. A likely cause, from the sources: Slint asks again for a frame
  from a timer of its own, which does not run inside the menu's loop. Nobody types then, but a page
  that changes meanwhile would stay old. Not looked into further.
- Memory, for task 4: one `slint-gate` process held 1,073,408 KB of working set (`tasklist`). It
  was the prototype in hand mode, about 50 seconds after its start, after one probe of 100 letters
  at 1.33 on the heavy fixture. Another, read 6 seconds after its start, held 337,504 KB. Neither
  was investigated.

### Every page, Slint B

Run 3 of the benchmarks (round B), as the program wrote it. Milliseconds, median / 95th
percentile / maximum.

#### 1.333 pixels per point, single letters

| Stage | first page (1) | middle page (15) | last page (31) | All 720 |
|---|---|---|---|---|
| **Total** | 40 / 54 / 93 | 40 / 54 / 54 | 40 / 41 / 54 | 40 / 53 / 93 |
| Waiting for an earlier compile | 0.4 / 0.7 / 0.8 | 0.4 / 0.8 / 0.9 | 0.4 / 0.7 / 0.7 | 0.4 / 0.7 / 0.9 |
| Compile | 24 / 28 / 61 | 24 / 27 / 31 | 24 / 25 / 29 | 24 / 27 / 61 |
| Hash, draw and compare | 5.1 / 5.8 / 14 | 4.7 / 5.8 / 10 | 4.0 / 4.4 / 4.7 | 4.7 / 5.7 / 14 |
| Other Rust | 6.4 / 10.0 / 26 | 6.8 / 7.4 / 8.3 | 6.7 / 7.0 / 7.5 | 6.7 / 7.4 / 26 |
| Strips, patching and copying | 0.1 / 0.1 / 0.9 | 0.1 / 0.1 / 0.5 | 0.1 / 0.1 / 0.1 | 0.1 / 0.1 / 0.9 |
| Back to the UI thread | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.4 | 0.1 / 0.1 / 0.6 | 0.1 / 0.1 / 0.6 |
| Upload and draw, to presented | 1.7 / 2.0 / 2.2 | 1.7 / 2.0 / 3.0 | 1.7 / 1.9 / 2.0 | 1.7 / 1.9 / 3.0 |
| Wait for the screen | 2.5 / 14 / 14 | 2.5 / 14 / 15 | 2.9 / 4.1 / 15 | 2.7 / 14 / 15 |
| Changed strips, KB | 198 / 397 / 2978 | 198 / 397 / 1786 | 198 / 397 / 397 | 198 / 397 / 2978 |

#### 1.333 pixels per point, burst of 10 letters a second

| Stage | first page (1) | middle page (15) | last page (31) | All 180 |
|---|---|---|---|---|
| **Total** | 45 / 52 / 60 | 47 / 52 / 57 | 45 / 51 / 52 | 46 / 52 / 60 |
| Waiting for an earlier compile | 0.4 / 0.6 / 0.8 | 0.5 / 0.6 / 0.8 | 0.4 / 0.6 / 0.6 | 0.4 / 0.6 / 0.8 |
| Compile | 24 / 26 / 32 | 24 / 25 / 29 | 24 / 25 / 26 | 24 / 26 / 32 |
| Hash, draw and compare | 5.0 / 5.3 / 14 | 4.7 / 5.8 / 6.0 | 4.1 / 4.4 / 4.8 | 4.7 / 5.4 / 14 |
| Other Rust | 6.6 / 7.2 / 7.5 | 6.8 / 7.3 / 7.9 | 6.8 / 7.0 / 7.3 | 6.7 / 7.2 / 7.9 |
| Strips, patching and copying | 0.1 / 0.1 / 0.8 | 0.1 / 0.1 / 0.1 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.8 |
| Back to the UI thread | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.5 | 0.1 / 0.1 / 0.5 |
| Upload and draw, to presented | 1.7 / 2.0 / 2.2 | 1.7 / 2.0 / 2.3 | 1.7 / 1.9 / 2.2 | 1.7 / 2.0 / 2.3 |
| Wait for the screen | 7.4 / 14 / 14 | 8.7 / 14 / 14 | 7.1 / 14 / 15 | 7.7 / 14 / 15 |
| Changed strips, KB | 198 / 397 / 2779 | 198 / 397 / 397 | 397 / 397 / 397 | 198 / 397 / 2779 |

#### 2 pixels per point, single letters

| Stage | first page (1) | middle page (15) | last page (31) | All 720 |
|---|---|---|---|---|
| **Total** | 53 / 54 / 107 | 53 / 54 / 66 | 53 / 54 / 54 | 53 / 54 / 107 |
| Waiting for an earlier compile | 0.5 / 0.7 / 0.8 | 0.5 / 0.7 / 0.8 | 0.4 / 0.5 / 1.0 | 0.4 / 0.7 / 1.0 |
| Compile | 24 / 27 / 63 | 24 / 26 / 28 | 25 / 27 / 29 | 24 / 27 / 63 |
| Hash, draw and compare | 7.0 / 7.6 / 19 | 6.6 / 7.9 / 14 | 5.8 / 6.4 / 8.6 | 6.6 / 7.7 / 19 |
| Other Rust | 6.9 / 13 / 33 | 7.1 / 7.6 / 9.0 | 6.9 / 7.5 / 8.7 | 7.0 / 7.7 / 33 |
| Strips, patching and copying | 0.1 / 0.2 / 2.7 | 0.1 / 0.3 / 1.2 | 0.2 / 0.2 / 0.6 | 0.1 / 0.2 / 2.7 |
| Back to the UI thread | 0.1 / 0.3 / 0.5 | 0.1 / 0.1 / 0.5 | 0.1 / 0.1 / 0.2 | 0.1 / 0.2 / 0.5 |
| Upload and draw, to presented | 1.7 / 2.1 / 3.5 | 1.7 / 2.0 / 2.3 | 1.8 / 2.1 / 2.5 | 1.7 / 2.1 / 3.5 |
| Wait for the screen | 12 / 13 / 15 | 13 / 13 / 14 | 13 / 14 / 15 | 13 / 14 / 15 |
| Changed strips, KB | 298 / 596 / 6550 | 298 / 893 / 3573 | 596 / 596 / 596 | 298 / 596 / 6550 |

#### 2 pixels per point, burst of 10 letters a second

| Stage | first page (1) | middle page (15) | last page (31) | All 180 |
|---|---|---|---|---|
| **Total** | 50 / 56 / 74 | 50 / 56 / 58 | 48 / 54 / 54 | 49 / 55 / 74 |
| Waiting for an earlier compile | 0.4 / 0.6 / 0.8 | 0.5 / 0.6 / 0.7 | 0.4 / 0.5 / 0.6 | 0.4 / 0.6 / 0.8 |
| Compile | 24 / 27 / 34 | 25 / 27 / 29 | 25 / 26 / 26 | 25 / 27 / 34 |
| Hash, draw and compare | 7.1 / 7.6 / 19 | 6.8 / 8.1 / 8.9 | 5.8 / 6.1 / 6.8 | 6.7 / 7.6 / 19 |
| Other Rust | 6.8 / 7.3 / 8.2 | 7.2 / 7.7 / 8.2 | 7.0 / 7.3 / 7.5 | 7.1 / 7.5 / 8.2 |
| Strips, patching and copying | 0.1 / 0.2 / 2.0 | 0.1 / 0.3 / 0.3 | 0.2 / 0.2 / 0.2 | 0.1 / 0.2 / 2.0 |
| Back to the UI thread | 0.1 / 0.2 / 0.4 | 0.1 / 0.1 / 0.1 | 0.1 / 0.1 / 0.2 | 0.1 / 0.1 / 0.4 |
| Upload and draw, to presented | 1.7 / 1.9 / 3.1 | 1.7 / 1.9 / 2.3 | 1.7 / 1.9 / 2.0 | 1.7 / 1.9 / 3.1 |
| Wait for the screen | 8.0 / 14 / 14 | 7.8 / 14 / 14 | 8.3 / 14 / 14 | 8.1 / 14 / 14 |
| Changed strips, KB | 298 / 596 / 6253 | 298 / 893 / 893 | 596 / 596 / 596 | 298 / 596 / 6253 |

### Not measured

- The time from the finger to the key event, and from the composed desktop to the light of the
  screen.
- The emoji panel, any input method, the place of the candidate window, and Narrator.
- Another display scaling than 100%, another machine, a laptop, and a calm machine for the whole
  session.
- Scrolling, resizing, opening, memory and program size (task 4).

## The source editor (task 3)

**Our own part of a typed letter, from the key press until the finished frame is handed to Windows,
took at most 15 ms at the 95th percentile in each of the fifteen full runs, over all places together.
One place of the slowest run came to 16 ms, rounded. Until the letter is on the screen, single letters
took 14 to 15 ms in 59 of the 60 cells of the table below and 26 ms in one, and a burst 17 to 27 ms.
So on the first clock the 16 ms of D1 hold. On the second they hold for single letters, except at 14
of 180 places, and not for the burst. D1 does not say which clock it means.** That is for task 4 and
the user to settle. No verdict is given here.

| Runs 9 to 15, median / 95th percentile, all places | Single letters | Burst |
|---|---|---|
| Our own part, to the finished frame | 3.5 to 7.0 / 5.7 to 11 ms | 3.4 to 6.6 / 4.2 to 15 ms |
| To the screen | 13 / 14 to 15 ms, once 26 ms | 11 to 18 / 18 to 27 ms |
| A frame of the prototype that shows nothing new, to the finished frame | | 1.5 to 2.7 / 1.9 to 4.2 ms |
| The same, to the screen | | 9.6 to 13 / 16 to 18 ms |

**The second clock contains the screen.** It shows a frame every 13.3 ms (75 Hz), and a finished frame
waits for its turn: up to 16 ms at the 95th percentile, and 20 ms at worst. The last two rows were
asked for at the moments of the burst, with the engine at rest. They hold Slint's draw of the window
and the wait, and no editing. To the screen their 95th percentile is 15 to 18 ms over runs 6 to 15,
and above 16 ms in 13 of 20 figures. So a frame alone uses up about the whole 16 ms on this screen. In
the calm run 10 it took 16 ms and the burst 18 to 19 ms, so editing added 2 to 3 ms. At 60 Hz a frame
lasts 16.7 ms.

**Under load our own part gets close to the limit.** The 15 ms, and the place with 16, come from the
burst of run 13 at 2 pixels per point with the page live, while a compiler of another project ran and
the processor load was 89%. At the 95th percentile with no compiler (runs 6 and 10) the burst was at
4.3 to 6.3 ms over all places and at most 7.8 at one place. Single letters were at 5.7 to 11 ms in the
same two runs, which is no less than under load. Their median does follow the load: 3.5 to 4.4 ms in
the calm run 10 and 5.7 to 6.9 ms in run 12.

**A frame that did not come.** In run 14 one letter waited 1.6 s for its frame, and the run after it
ended because a frame did not come within 30 s. The cause is not known, see
[below](#a-frame-that-did-not-come).

**Letters over the limit.** Apart from that letter, the slowest letter of our own part was over 16 ms
in 18 of the 120 cells, with 17 to 33 ms, 16 of them of single letters. How many letters that were is
not in the output. To the screen the slowest one took 39 ms (run 8), and the 95th percentile of single
letters was 22 to 27 ms at 14 of 180 places, all in the note with an error, where some letters missed
a frame. In run 15, at a load of 100%, two of these places were in one cell and took it to 26 ms. The
check against the screen, below, saw letters a frame late more often than this clock.

Single letters go out right after the previous picture is on screen, so they are locked to the
refresh. The burst is closer to a real key.

What was on: colours, wrap, line numbers, a wavy mark under a warning or an error in the paragraph
being typed, the proxy with the whole paragraph, and the typeset page of the right half. The benchmark
checks that the mark is in view and covers the right words before the first letter and after the last
one.

![The source editor beside the page, a warning under a font that does not exist](source-editor-warning.png)

![An error in the paragraph being typed](source-editor-error.png)

### All benchmark runs of the source editor

Median / 95th percentile in milliseconds, all places together (720 single letters or 180 of the burst
in a cell). **Warning**: the note has a warning and compiles, so the page is drawn too, in the burst
after each letter, and with single letters about once in three, because they come faster than it
compiles. **Error**: it does not compile, and the page keeps its last good picture. 1.33 and 2 are
pixels per point, which is 1 and 1.5 pixels per logical pixel for the rows of the source.

**Runs 1 to 8 started the clock of a letter late**, when the UI thread took the key up, so a wait for
a busy thread was missing. A review found this. Runs 9 to 15 start it before. The wait turned out
small, 0.1 to 0.2 ms in the median and at most 1.0 ms at the 95th percentile, 11 ms at worst.

To the screen:

| Run | 1.33 warning, single | 1.33 warning, burst | 1.33 error, single | 1.33 error, burst | 2 warning, single | 2 warning, burst | 2 error, single | 2 error, burst | Empty frame, 1.33 | Empty frame, 2 |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 13 / 14 | 13 / 19 | 13 / 14 | 12 / 18 | 13 / 14 | 13 / 19 | 13 / 14 | 13 / 18 | | |
| 2 | 13 / 14 | 16 / 22 | 13 / 14 | 16 / 21 | 13 / 14 | 17 / 24 | 13 / 14 | 16 / 22 | | |
| 3 | 13 / 14 | 15 / 22 | 13 / 14 | 15 / 20 | 13 / 14 | 16 / 23 | 13 / 14 | 13 / 19 | | |
| 4 | 13 / 14 | 15 / 21 | 13 / 14 | 15 / 21 | 13 / 14 | 14 / 20 | 13 / 14 | 15 / 20 | | |
| 5 | 13 / 14 | 14 / 19 | 13 / 14 | 14 / 20 | 13 / 14 | 15 / 22 | 13 / 14 | 14 / 20 | | |
| 6 | 13 / 14 | 13 / 19 | 13 / 14 | 13 / 19 | 13 / 14 | 13 / 20 | 13 / 14 | 13 / 18 | 11 / 17 | 12 / 17 |
| 7 | 13 / 14 | 13 / 18 | 13 / 14 | 12 / 18 | 13 / 14 | 13 / 18 | 13 / 14 | 13 / 18 | 12 / 16 | 11 / 16 |
| 8 | 13 / 14 | 15 / 21 | 13 / 14 | 12 / 18 | 13 / 14 | 11 / 17 | 13 / 14 | 12 / 18 | 13 / 17 | 11 / 15 |
| 9 | 13 / 14 | 15 / 21 | 13 / 15 | 15 / 21 | 13 / 14 | 15 / 21 | 13 / 14 | 13 / 19 | 11 / 17 | 11 / 17 |
| 10 | 13 / 14 | 12 / 18 | 13 / 14 | 12 / 18 | 13 / 14 | 12 / 18 | 13 / 14 | 13 / 19 | 9.8 / 16 | 10 / 16 |
| 11 | 13 / 14 | 11 / 18 | 13 / 14 | 13 / 20 | 13 / 14 | 16 / 22 | 13 / 14 | 16 / 22 | 9.6 / 16 | 13 / 18 |
| 12 | 13 / 14 | 16 / 22 | 13 / 14 | 16 / 22 | 13 / 14 | 17 / 24 | 13 / 14 | 14 / 20 | 13 / 18 | 12 / 18 |
| 13 | 13 / 14 | 14 / 20 | 13 / 14 | 15 / 20 | 13 / 14 | 18 / 27 | 13 / 14 | 16 / 22 | 11 / 17 | 13 / 18 |
| 14 | 13 / 14 | 13 / 19 | 13 / 14 | 14 / 19 | 13 / 14 | 12 / 18 | 13 / 14 | 12 / 18 | 10 / 16 | 11 / 17 |
| 15 | 13 / 14 | 16 / 21 | 13 / 26 | 16 / 21 | 13 / 14 | 16 / 22 | 13 / 14 | 15 / 21 | 13 / 18 | 13 / 18 |

Our own part, to the finished frame:

| Run | 1.33 warning, single | 1.33 warning, burst | 1.33 error, single | 1.33 error, burst | 2 warning, single | 2 warning, burst | 2 error, single | 2 error, burst | Empty frame, 1.33 | Empty frame, 2 |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 3.6 / 8.1 | 3.8 / 5.9 | 3.8 / 8.7 | 3.4 / 4.4 | 4.3 / 6.2 | 4.2 / 5.3 | 4.8 / 8.1 | 3.9 / 5.0 | | |
| 2 | 6.6 / 8.2 | 6.0 / 12 | 6.3 / 9.2 | 5.9 / 7.0 | 6.6 / 8.5 | 6.1 / 13 | 6.8 / 8.5 | 6.1 / 7.6 | | |
| 3 | 5.9 / 8.2 | 5.2 / 9.9 | 5.3 / 7.7 | 5.1 / 6.7 | 6.6 / 8.6 | 6.0 / 12 | 5.0 / 8.2 | 4.6 / 5.8 | | |
| 4 | 6.2 / 8.2 | 5.1 / 7.5 | 6.2 / 8.0 | 5.5 / 6.9 | 5.3 / 7.0 | 4.7 / 5.7 | 5.8 / 7.7 | 5.1 / 6.8 | | |
| 5 | 4.9 / 7.7 | 4.7 / 5.6 | 5.1 / 7.7 | 4.1 / 6.6 | 5.7 / 7.3 | 5.5 / 10 | 5.6 / 7.6 | 4.9 / 6.6 | | |
| 6 | 5.9 / 10 | 3.6 / 5.5 | 4.6 / 8.5 | 3.7 / 5.4 | 6.0 / 9.7 | 3.8 / 5.7 | 5.8 / 9.8 | 3.7 / 5.3 | | |
| 7 | 3.8 / 5.4 | 3.4 / 4.2 | 3.9 / 10 | 3.5 / 4.2 | 4.1 / 6.6 | 3.6 / 5.1 | 4.4 / 6.1 | 3.7 / 5.0 | | |
| 8 | 5.5 / 7.5 | 5.0 / 6.5 | 3.8 / 7.5 | 3.5 / 4.3 | 4.0 / 10 | 3.2 / 3.7 | 3.9 / 8.0 | 3.4 / 5.2 | | |
| 9 | 5.9 / 7.7 | 5.5 / 6.6 | 6.1 / 9.7 | 5.3 / 6.4 | 5.9 / 7.5 | 5.1 / 7.9 | 5.3 / 9.7 | 3.9 / 5.8 | 2.1 / 3.3 | 2.3 / 3.1 |
| 10 | 4.4 / 11 | 3.6 / 4.6 | 3.5 / 11 | 3.6 / 4.4 | 4.0 / 5.7 | 3.5 / 4.3 | 3.8 / 7.3 | 3.9 / 6.3 | 1.5 / 2.2 | 1.5 / 1.9 |
| 11 | 4.4 / 11 | 3.4 / 4.2 | 5.3 / 9.0 | 4.8 / 6.3 | 6.6 / 8.6 | 5.9 / 12 | 6.9 / 9.9 | 6.1 / 7.6 | 1.5 / 2.0 | 2.6 / 4.2 |
| 12 | 6.3 / 8.6 | 5.8 / 12 | 6.9 / 9.5 | 5.9 / 7.1 | 6.5 / 8.4 | 6.0 / 13 | 5.7 / 8.2 | 4.9 / 6.7 | 2.6 / 3.9 | 2.6 / 3.7 |
| 13 | 5.4 / 7.2 | 4.6 / 6.4 | 6.4 / 8.4 | 5.4 / 7.0 | 7.0 / 8.8 | 6.6 / 15 | 6.7 / 9.3 | 6.1 / 7.6 | 1.8 / 3.4 | 2.6 / 3.6 |
| 14 | 4.4 / 5.9 | 3.8 / 5.5 | 5.5 / 6.8 | 4.4 / 5.8 | 4.8 / 7.3 | 3.8 / 5.0 | 3.5 / 7.1 | 3.6 / 4.8 | 1.5 / 2.2 | 1.8 / 2.7 |
| 15 | 5.8 / 7.6 | 5.6 / 10 | 5.9 / 11 | 5.7 / 6.7 | 6.1 / 7.8 | 5.8 / 12 | 5.7 / 9.5 | 5.7 / 6.7 | 2.6 / 3.2 | 2.7 / 3.3 |

An empty frame is 60 frames in runs 6 to 8 and 180 in runs 9 to 15.

The slowest letter of each cell, in the order 1.33 warning, 1.33 error, 2 warning, 2 error:

| Run | To the screen, single | To the screen, burst | Our own part, single | Our own part, burst |
|---|---|---|---|---|
| 1 | 27, 15, 26, 27 | 26, 20, 20, 20 | 12, 9.8, 16, 18 | 13, 8.8, 13, 11 |
| 2 | 27, 27, 27, 27 | 29, 23, 29, 23 | 12, 14, 19, 14 | 14, 14, 15, 12 |
| 3 | 27, 28, 27, 27 | 26, 22, 30, 20 | 11, 19, 23, 15 | 14, 13, 14, 13 |
| 4 | 26, 27, 26, 26 | 27, 23, 21, 21 | 11, 18, 21, 11 | 13, 12, 7.1, 13 |
| 5 | 26, 25, 26, 27 | 27, 22, 27, 22 | 13, 11, 14, 17 | 13, 11, 14, 13 |
| 6 | 26, 29, 28, 28 | 24, 21, 26, 21 | 14, 14, 16, 16 | 11, 9.9, 14, 11 |
| 7 | 15, 28, 15, 26 | 26, 20, 27, 21 | 7.6, 13, 9.5, 11 | 14, 10, 13, 13 |
| 8 | 27, 27, 39, 14 | 24, 21, 18, 20 | 12, 15, 33, 9.8 | 14, 9.5, 4.5, 10 |
| 9 | 15, 28, 26, 27 | 27, 22, 28, 21 | 9.2, 17, 14, 12 | 14, 13, 13, 12 |
| 10 | 28, 27, 14, 27 | 19, 19, 27, 25 | 15, 15, 10, 13 | 5.1, 11, 13, 10 |
| 11 | 26, 28, 27, 28 | 19, 22, 31, 24 | 15, 16, 16, 19 | 5.5, 9.8, 16, 14 |
| 12 | 27, 27, 27, 27 | 30, 23, 30, 23 | 12, 19, 15, 15 | 16, 14, 17, 12 |
| 13 | 15, 27, 26, 27 | 28, 22, 32, 23 | 8.6, 15, 18, 17 | 15, 12, 17, 13 |
| 14 | 15, 27, 26, 1587 | 26, 22, 20, 23 | 8.5, 17, 15, 1577 | 13, 12, 5.8, 11 |
| 15 | 25, 28, 26, 28 | 27, 23, 28, 25 | 10, 18, 19, 16 | 14, 14, 15, 15 |

A compiler of another project ran during most runs. It and the processor load were sampled every two
seconds, and looked at right before and after each run:

| Run | Before | Compiler during, samples | Load during, median and maximum | After |
|---|---|---|---|---|
| 1 | no compiler, 74% | 34 of 85 | 35%, 100% | compiler |
| 2 | no compiler, 71% | 56 of 86 | 100%, 100% | compiler |
| 3 | no compiler, 87% | 55 of 86 | 84%, 100% | compiler |
| 4 | no compiler, 100% | 74 of 85 | 78%, 100% | compiler |
| 5 | no compiler, 59% | 63 of 84 | 81%, 100% | compiler |
| 6 | no compiler, 38% | 0 of 92 | 43%, 82% | no compiler |
| 7 | no compiler, 8% | 75 of 91 | 27%, 74% | no compiler |
| 8 | compiler, 37% | 50 of 91 | 28%, 100% | no compiler |
| 9 | no compiler, 68% | 49 of 103 | 81%, 100% | no compiler |
| 10 | no compiler, 27% | 0 of 103 | 19%, 95% | no compiler |
| 11 | no compiler, 15% | 24 of 101 | 77%, 100% | compiler |
| 12 | compiler, 100% | 103 of 103 | 100%, 100% | compiler |
| 13 | compiler, 69% | 93 of 103 | 89%, 100% | compiler |
| 14 | compiler, 93% | 104 of 104 | 39%, 83% | compiler |
| 15 | compiler, 99% | 99 of 99 | 100%, 100% | compiler |

These are all the full runs made on the finished editor before this text. Runs 1 to 5 used the code of
`c752053`, runs 6 to 8 that of `4968934`, runs 9 to 13 that of `922057f` and runs 14 and 15 that of
`c0a209c`, where only a comment differs. The window was in front throughout in all but two. In run 14
it was not at 220 checks and lost the focus twice. Run 6 was behind another window at 2613 of its
checks, more than half. It did not differ from the others, but its figures to the screen are the least
certain. Its window reported no loss of focus, which is not explained. No run got a key from somebody
else.

The slow burst figures of our own part, 10 ms and more, all come with the page live and a busy
processor (runs 2, 3, 5, 11, 12, 13 and 15). Load alone does not explain them: run 4 was as busy and
had 7.5 and 5.7 ms. They sit in the stage "Upload and draw", so a likely reason is that the frame of
the letter waits behind a frame of the page. That was not looked into.

### Stages, run 13

Of the runs with the corrected clock, the one with the slowest 95th percentile of our own part. Median
/ 95th percentile in milliseconds, all places.

| Stage | 1.33 warning, single | 1.33 warning, burst | 1.33 error, single | 1.33 error, burst | 2 warning, single | 2 warning, burst | 2 error, single | 2 error, burst |
|---|---|---|---|---|---|---|---|---|
| **Total, to the screen** | 13 / 14 | 14 / 20 | 13 / 14 | 15 / 20 | 13 / 14 | 18 / 27 | 13 / 14 | 16 / 22 |
| **Our part, to presented** | 5.4 / 7.2 | 4.6 / 6.4 | 6.4 / 8.4 | 5.4 / 7.0 | 7.0 / 8.8 | 6.6 / 15 | 6.7 / 9.3 | 6.1 / 7.6 |
| Wait for the UI thread | 0.1 / 0.5 | 0.1 / 0.2 | 0.1 / 0.5 | 0.1 / 0.3 | 0.1 / 0.5 | 0.2 / 1.0 | 0.1 / 0.4 | 0.1 / 0.3 |
| Slint, to the document | 0.5 / 0.8 | 0.5 / 0.8 | 0.6 / 0.8 | 0.6 / 0.9 | 0.7 / 0.9 | 0.7 / 1.0 | 0.6 / 1.0 | 0.7 / 0.9 |
| Edit and parse | 0.2 / 0.2 | 0.2 / 0.2 | 0.2 / 0.2 | 0.2 / 0.2 | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.2 | 0.2 / 0.2 |
| Colours | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.3 |
| Wrap and shape | 0.4 / 0.6 | 0.4 / 0.7 | 0.3 / 0.6 | 0.4 / 0.7 | 0.4 / 0.6 | 0.5 / 0.7 | 0.4 / 0.6 | 0.5 / 0.7 |
| Draw the rows | 0.6 / 0.7 | 0.5 / 0.7 | 0.6 / 0.7 | 0.6 / 0.8 | 0.7 / 1.0 | 0.7 / 1.1 | 0.7 / 1.0 | 0.7 / 1.0 |
| Hand over | 0.0 / 0.1 | 0.0 / 0.1 | 0.1 / 0.1 | 0.1 / 0.1 | 0.0 / 0.1 | 0.1 / 0.1 | 0.1 / 0.1 | 0.1 / 0.1 |
| Upload and draw, to presented | 3.4 / 5.0 | 2.7 / 3.8 | 4.3 / 6.1 | 3.1 / 4.2 | 4.4 / 6.1 | 3.7 / 11 | 4.2 / 6.4 | 3.4 / 4.6 |
| Wait for the screen | 7.8 / 9.5 | 9.4 / 15 | 6.9 / 8.9 | 9.5 / 15 | 6.3 / 7.8 | 9.8 / 16 | 6.8 / 8.7 | 9.6 / 15 |
| New row pictures, KB | 50 / 150 | 50 / 150 | 50 / 150 | 50 / 150 | 112 / 338 | 112 / 338 | 112 / 338 | 112 / 338 |
| New row pictures | 1.0 / 3.0 | 1.0 / 3.0 | 1.0 / 3.0 | 1.0 / 3.0 | 1.0 / 3.0 | 1.0 / 3.0 | 1.0 / 3.0 | 1.0 / 3.0 |
| To the screen, first place | 13 / 14 | 15 / 20 | 13 / 14 | 14 / 20 | 13 / 14 | 17 / 25 | 13 / 26 | 16 / 21 |
| Our part, first place | 5.3 / 6.6 | 5.0 / 8.6 | 5.4 / 7.9 | 4.3 / 5.6 | 7.2 / 9.1 | 6.6 / 14 | 7.0 / 11 | 6.3 / 8.1 |
| To the screen, middle place | 13 / 14 | 14 / 21 | 13 / 14 | 17 / 22 | 13 / 14 | 18 / 26 | 13 / 15 | 16 / 22 |
| Our part, middle place | 6.2 / 7.7 | 5.2 / 6.4 | 6.9 / 8.5 | 6.2 / 7.2 | 7.1 / 8.6 | 6.8 / 15 | 7.1 / 9.9 | 6.3 / 7.6 |
| To the screen, last place | 13 / 14 | 13 / 19 | 13 / 14 | 14 / 20 | 13 / 14 | 17 / 27 | 13 / 14 | 14 / 20 |
| Our part, last place | 5.1 / 6.6 | 4.1 / 5.6 | 6.8 / 8.5 | 5.1 / 6.4 | 6.7 / 8.4 | 6.2 / 16 | 5.6 / 7.3 | 5.5 / 7.0 |

Our own code for the letter, from "Edit and parse" to "Hand over", costs 0.9 to 1.8 ms together in the
medians of all runs. The [rationale](rationale.md) measured 1.6 ms for D5 without a window. The larger
part is Slint's upload and draw of the whole window. Most letters need one new row picture, a letter
that moves a wrap needs up to seven.

### Is the picture right

- **Against the screen.** At each of the 12 places of a run, 45 more letters were timed from the key
  press to changed pixels read from the screen, with the caret hidden. The median was 14 or 15 ms at
  all 180 places. The 95th percentile was at most 16 at 149 of them and 17 to 29 at 31, all but one
  with the warning note, in runs 2 to 5, 8, 9 and 11 to 15. The `DwmFlush` clock gave 14 for the
  single letters of the same places with that note. One read takes 13 ms, so a letter that just misses
  one shows a frame later than it came. Whether these letters were late, or only read late, was not
  settled. As for the page, a figure "to the screen" may be a frame too good for some letters.
- **Against a fresh build.** After each place the rows on screen were compared, pixel by pixel, with
  rows built from nothing for the same text: 0 of 40 or 41 rows differed at all 180 places. The text
  given to the page to compile was that of the editor.

### A frame that did not come

- **Run 14**: one single letter, at the last place with the error note at 2, was presented after 1577
  ms. 1575 of them are in the stage "Upload and draw", so the letter was in the model and its frame
  was late.
- **The run after it**, which has no number, on the same code, ended at another place, the middle one
  with the error note at 1.33, with "no picture came to the screen: 1 pictures wait for a frame",
  which is a wait of 30 s. It gave no figures and is not in the tables.

Both were with the error note. In run 14 our window lost the focus twice, and after the second run the
window of another program was in front, so a person at the computer may have a part in it. It is the
same sign as check 5 of the [page part](#checks-of-the-later-code).

A full machine can hold back the whole desktop. Later that night, with the processor at 100%, 0.5 of
16 GB of memory free and no window of the prototype open, one `DwmFlush` took 354 ms. Whether that is
what happened here is open: the load was lower, 39% in the median of run 14 and 24% in the run after
it, and nobody noted the free memory. Run 15, at 100%, had no such frame.

Two short tries with a second window of the prototype placed over the first did not bring it back.
They prove little: the second window did not have the focus, and each try ended early, when the check
against the screen could no longer see the caret. To a student this would be an editor that stands
still while they type, so the cause should be found before the editor is built on this. The next runs
should note the free memory too.

### Outside probe of the source editor

`--probe` of task 2, unchanged, on the code of `c752053`: 100 real key presses into the prototype
started with `--source`, the caret set by a click into the paragraph of line 33, first changed pixel
of the client area. There was no error mark in that paragraph. Median / 95th percentile / maximum in
milliseconds.

| Density | Key to screen | One read of the screen | Compilers before, after |
|---|---|---|---|
| 1.33 | 29 / 49 / 54 | 24 | 3, 1 |
| 1.33 | 28 / 47 / 51 | 22 | 1, 2 |
| 2 | 21 / 28 / 49 | 15 | 0, 0 |
| 2 | 26 / 44 / 51 | 17 | 2, 2 |

One read of the whole client area costs 15 to 24 ms here, as much as the limit itself. The median is 5
to 9 ms above one read and the 95th percentile 13 to 27 ms. So the probe cannot decide about 16 ms.

### Method, where it differs from the page

- The machine, the fixture, the window and the letters are those of [Machine and
  method](#machine-and-method). The window shows Split: the source on the left, the page on the right.
  Font: JetBrains Mono, as installed on this machine (without it the prototype takes Consolas).
- Each letter goes in inside a paragraph, right before the marked words, near the start, in the middle
  and at the end of the note. With the letters the paragraph grows from 3 to 8, 6 to 12 and 2 to 7
  visual rows.
- The clock starts right before the letter is given to the UI thread. "Our own part" ends when the
  draw of the window with the letter in it has returned. "To the screen" ends at the first return of
  `DwmFlush` that began after that, as for the page.
- In the burst each letter is due 0 to 14 ms after a grid of 100 ms, from a fixed seed. 100 ms alone
  is 7.5 frames, and would meet the screen at only two moments of its frame.

#### The page again

Its benchmark shares the clock and the driver, so it ran three more times:

| Page run | Single, 1.33 | Burst, 1.33 | Single, 2 | Burst, 2 | Load |
|---|---|---|---|---|---|
| code of `4968934` | 40 / 54 | 47 / 55 | 53 / 54 | 50 / 58 | no compiler, median 11%, maximum 28% |
| `922057f`, with the clock started earlier | 66 / 93 | 66 / 96 | 93 / 108 | 90 / 110 | a compiler in 35 of 82 samples, median 77%, 100% in the last part with no compiler seen |
| the same | 40 / 54 | 48 / 55 | 53 / 80 | 58 / 80 | a compiler in 1 of 65 samples, median 25%, maximum 85% |

The second is the slowest page run so far. It is over the 66 ms of D1 at the 95th percentile at both
densities, and at 2 also in the median, which no run of task 2 was. Its engine took 52 ms for a
compile at 2 in the median, twice the usual, while the wait for an earlier compile, where the changed
clock would show, was 0.7 ms, and 1.2 ms at the 95th percentile. So the load is the likely cause, not
the clock. The third run is over the limit at 2, at the 95th percentile. Both add to the open question
of the [page part](#the-page-task-2): task 4 has to measure both apps under the same load.

```sh
cd spikes/slint-gate
cargo build --release --locked
./target/release/slint-gate --source                       # by hand
./target/release/slint-gate --source --bench --out bench.md
./target/release/slint-gate --source --keys
powershell -File screen-reader.ps1 -ProcessId <process id> # of a running slint-gate --source
```

### Real keys and what a screen reader gets

`--source --keys` on the code of `922057f`, the same key presses as [for the page](#real-keys---keys),
into the source editor:

```
layout 04150415
expected: zażółć gęślą jaźń zażółć gęślą jaźń
arrived:  zażółć gęślą jaźń zażółć gęślą jaźń
the document is as expected: AltGr and dead key letters arrived
```

`screen-reader.ps1` reads the window over UI Automation, the interface Narrator uses. It finds an edit
field named "Typst source" that has the focus, gets the text of the caret's line and the letter at the
caret right, and after it moves the caret to places 3, 4 and 5 of the paragraph it gets the letters of
those places. During `--keys` it saw each new letter and each new caret place. Later, on a busy
machine (100% load when it was looked at), it saw only 1 to 18 moves in four tries, and in three more
it did not find the field within its 5 s. In one of the four it took more than 5 s to attach and the
run ended 1.6 s later, so the load is the likely reason. The letters arrived in all of these but one,
which stopped because our window was not in front. For a moment after a letter the caret it reads is
one place behind the text. This shows that the data is there. **It does not show that Narrator says
it**, which is criterion 4 and is left for a person.

### For a person to try (criteria 3 and 4)

Start the prototype with `cargo run --release --locked -- --source` in `spikes/slint-gate/`, and click
into the source on the left. Nothing is saved.

| Row | Do | Pass when | Result |
|---|---|---|---|
| Emoji panel | Click at the end of a paragraph, Win + full stop, pick an emoji | It arrives in the source and on the page, and the panel opens at the caret | open |
| Japanese composition | Add the Japanese input method in the Windows language settings, switch to Hiragana, type `nihongo`, press Space, then Enter | The composition shows at the caret with a line under it, the chosen word arrives in the text | open |
| Candidate window, short | During that composition, in a paragraph of one row | The candidate window opens at the caret | open |
| Candidate window, wrapped | The same with the caret in the third row of a long paragraph, then after scrolling by some rows | The candidate window opens at the caret, not at the first row | open |
| AltGr and dead key by hand | Type `zażółć gęślą jaźń`, and `~` then `z` | The letters arrive (`--keys` already sent them) | open |
| Narrator, line | Start Narrator (Win + Ctrl + Enter), press Down and Up between paragraphs | It reads the line the caret comes to | open |
| Narrator, letter | Press Right and Left within a line | It says the letter passed | open |
| Narrator, typing | Type a few letters | It says them, if typing echo is on in its settings | open |

Known limits of the prototype, not to be counted as failures:

- The proxy holds one paragraph, so Narrator's "line" is the whole paragraph, not one visual row, and
  Ctrl + Home and Ctrl + End stay in that paragraph.
- Select all takes the caret's paragraph. A selection over several paragraphs can be typed over and
  deleted, but copy and cut do nothing with it.
- End, and a click past the end, on a row that breaks inside a long word put the caret before the last
  letter of that row, because the place after it belongs to the next row.
- After the window moves to a screen with another scaling, the source is drawn for the old one until
  the window is resized.
- There is no undo, no scrollbar, no find and no spelling mark.
- A note shorter than the window can be scrolled by one line.
- Emoji fonts made of bitmaps are drawn wrong. Segoe UI Emoji, the one of Windows, is drawn right.
- The page is not fitted to its half of the window and runs out of it on the right.

### For the later tasks, from the source editor

- **A proxy that lies wholly left of the window loses the focus at the next key.** In the benchmark
  letters went missing that way. The proxy is now as wide as the caret's distance from the left edge
  plus one pixel, so it always reaches the window. The rule about the upper and lower edge from task 2
  holds as well.
- Slint sends input method events only to a focused `TextInput`, so the source editor and the page
  each need a proxy (D14).
- `TextInput` reports the new place of its cursor before it reports the edit. The editor has to take
  the text first, or it moves the caret in the old text.
- `cosmic-text` does not shape a line that is new and was never shaped, unless its buffer is marked as
  changed. Its Home and End go to the ends of the paragraph, not of the visual row, so ours are our
  own. It puts the baseline of an empty line in the middle of the row.
- Marks move with the text typed before them until the engine answers the newest text. Without that a
  wavy line sits under the wrong words for the length of a compile.
- A caret at a wrap needs a side: the same place in the text is the end of one row and the start of
  the next. The prototype has only the start.
- With two proxies in one window, Tab moves between them. The page's proxy is switched off beside the
  source editor. Before that, a letter after Tab went into the page's own copy of the text and was
  lost.
- `cosmic-text` panics on a line that holds paragraphs of different directions, such as Latin text,
  the separator U+2029 and Hebrew (`shape.rs`, read and not tried). The real editor has to split or
  replace such characters before it lays a note out, with a test, or a note from someone else could
  end the app.
- The walk of the highlights is cut to the lines in view, so it no longer grows with the note, as the
  rationale asked. Parsing still does.
- The empty frame is the measure to put beside any limit "to the screen".

### Not measured, source editor

- Narrator itself, the emoji panel, any input method and the place of the candidate window.
- Pasting and typing over a selection of many paragraphs. Their rules have tests, the time was not
  taken.
- Another refresh rate, another display scaling and another machine.
- A note longer than the fixture (criterion 24).
- Scrolling. It was tried with the wheel and Page Down and looked right, but not timed.
