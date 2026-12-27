<!-- report 1, 2026-12-27T17:30:32.127Z -->

I found no blocker or major problem in the code of this part. The verdict is CHANGES only because the handed-over description lacks the required red-run evidence. Adding text to the description fixes that; no code has to change.

## Findings

1. `<scratchpad>/r5/description.md`:29-30 | major (evidence, not code)
   - **Problem:** The task is T2 with logic (state transitions, the download gate, lookups), so it needs red-to-green evidence. The description only says "Each topic has a red test commit before its fix" and gives the green totals. It names no red commit, shows no failing output, and does not name the break each test catches. My brief had no commit list either.
   - **Scenario:** A test that was red because of a compile error, or was never red, looks the same here as a real red run. For example, nobody reading the pull request can tell whether `a_lookup_answers_nothing_of_a_folder_closed_while_it_ran` failed on its assertion before `on_shown` existed.
   - **Note on severity:** This falls outside the severity rule in your brief. I rate it major because my standing review rules make missing red evidence a major finding.
   - **Fix:** For each topic (stale revision, folder close and ticket, typing gate, retry of a refused page, byte order mark, `page_map`), add the red commit's hash, its failing assertion line, and the break each new logic test catches. If you already have this, paste it in; this finding is then closed.

2. `<main checkout>/.claude/worktrees/review-0027-3-r5/src-tauri/src/page_pixels.rs`:475-479 | minor
   - **Problem:** A page once drawn by a later try keeps starting from that try, even after the content that made the renderer fail is gone.
   - **Scenario:** A student at 100% adds text filled with a 10pt tiling, and the page is drawn at a density 1.5% off. They then delete that text. Each edit finds the kept picture on screen, starts from `kept.part`, succeeds, and stores the same `part` again. The page stays slightly off the asked density, so its text is a little soft. This lasts until they zoom or the kept picture is dropped.
   - **Lines:** `let first = first.map_or(0, |kept| kept.part);`, with `part` stored again at line 530.
   - **Fix:** Try part 0 first on a settled compile, or whenever the page is drawn whole. This can wait for task 5.

## What I traced without finding a problem

- **Folder close against typeset:** The ticket is taken before the path check, and `close_folder` runs after the access gate changes. The final `closed_since` check covers a close that lands after the page was stored. The `slot` guard is released before the second `self.slot()`, so there is no deadlock.
- **Lookups:** All five go through `on_shown`, which compares the document itself and not only the revision number.
- **Pictures:** An answer dropped as stale leaves a kept picture whose hash or density no longer matches what the page holds. The next answer is then a whole page, not a wrong patch.
- **Download gate:** Every compile that uses the engine's packages holds `gate`, and the typing guard is dropped before `gate`, also after a panic. An export or `render_math` therefore never runs under a typing refusal.
- **Interfaces:** The commands only hand over. `src/lib/api.ts` agrees with `src/bindings.ts` in argument order and shape, and the Commands table of the spec matches the code.

## Not checked

- **Test, lint and build runs:** I have no shell, so the green totals (551, 1500 and 27 passed) are taken from the description.
- **Commit order and contents:** I had no commit list, and the git data lies outside the root I was allowed to read.
- **Whether `src/bindings.ts` was regenerated and not hand edited:** I compared it with the Rust types by eye only.
- **Criterion 53 (latency in the real app window):** It needs a measured run, and the diff adds no new numbers.
- **`src-tauri/src/page_map.rs`:** It is outside my part. I read only its public types, the byte order mark handling and the entry points the engine calls.

## Verdict

CHANGES
