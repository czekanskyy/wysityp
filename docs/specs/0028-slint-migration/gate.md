# Gate of spec 0028

This file holds the reports of the gate. So far it has the part about the page (task 2). The source
editor (task 3) and the window, size, memory, start and CI (task 4) are added by those tasks, and
task 4 writes the verdict.

## The page (task 2)

**For single letters the page part of D1 holds on this machine in the median of every run, and in
the 95th percentile of 12 of the 21 full runs listed below. One of the 12, check 14, is on the line:
its 66 ms is a rounded figure, as are Tauri's. Of the other nine, one had a fault of the benchmark,
and what slowed the rest is open.** The Slint prototype and the page of the Tauri app were measured
in one session on the same note. Where rounds **A** and **B** are named below, they are two rounds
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
- Scrolling, resizing, opening, memory and program size (task 4), and the source editor (task 3).
